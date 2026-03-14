import { useMemo, useState } from "react";
import PageTitle from "@/components/page-title";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type ParsedTokenAccount = {
    pubkey: string;
    mint: string;
    tokenAmountUi: number;
    decimals: number;
    state: string;
    lamports: number;
    rentExemptReserveUi: number;
    closeAuthority?: string;
};

type ScanResult = {
    owner: string;
    accountCount: number;
    totalRecoverableSol: number;
    accounts: ParsedTokenAccount[];
};

const RPC_URL = "https://api.mainnet-beta.solana.com";

async function postRpc<T>(method: string, params: unknown[]): Promise<T> {
    const response = await fetch(RPC_URL, {
        method: "POST",
        headers: {
            "content-type": "application/json",
        },
        body: JSON.stringify({
            jsonrpc: "2.0",
            id: "solana-preview",
            method,
            params,
        }),
    });

    if (!response.ok) {
        throw new Error(`RPC request failed (${response.status})`);
    }

    const payload = (await response.json()) as { result?: T; error?: { message?: string } };

    if (payload.error) {
        throw new Error(payload.error.message || "RPC error");
    }

    if (!payload.result) {
        throw new Error("RPC result is empty");
    }

    return payload.result;
}

function formatSol(value: number) {
    return value.toLocaleString(undefined, { maximumFractionDigits: 9 });
}

export default function SolanaAccountPreview() {
    const [wallet, setWallet] = useState("");
    const [isScanning, setIsScanning] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [result, setResult] = useState<ScanResult | null>(null);

    const hasScanned = !!result || !!error;

    const closeableAccounts = useMemo(() => {
        return result?.accounts ?? [];
    }, [result]);

    const runScan = async () => {
        const owner = wallet.trim();

        if (!owner) {
            setError("Please enter a wallet address.");
            setResult(null);
            return;
        }

        setIsScanning(true);
        setError(null);

        try {
            const accountData = await postRpc<{
                value: Array<{
                    pubkey: string;
                    account: {
                        lamports: number;
                        data: {
                            parsed?: {
                                info?: {
                                    mint?: string;
                                    state?: string;
                                    tokenAmount?: { uiAmount?: number; decimals?: number };
                                    closeAuthority?: string;
                                    isNative?: boolean;
                                    rentExemptReserve?: { uiAmount?: number };
                                };
                            };
                        };
                    };
                }>;
            }>("getTokenAccountsByOwner", [owner, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }, { encoding: "jsonParsed" }]);

            const accounts: ParsedTokenAccount[] = accountData.value
                .map((tokenAccount) => {
                    const info = tokenAccount.account.data.parsed?.info;
                    const tokenAmountUi = info?.tokenAmount?.uiAmount ?? 0;

                    return {
                        pubkey: tokenAccount.pubkey,
                        mint: info?.mint ?? "unknown",
                        tokenAmountUi,
                        decimals: info?.tokenAmount?.decimals ?? 0,
                        state: info?.state ?? "unknown",
                        lamports: tokenAccount.account.lamports,
                        rentExemptReserveUi: info?.rentExemptReserve?.uiAmount ?? tokenAccount.account.lamports / 1_000_000_000,
                        closeAuthority: info?.closeAuthority,
                    };
                })
                .filter((account) => account.tokenAmountUi === 0);

            const totalRecoverableSol = accounts.reduce((sum, account) => {
                return sum + account.lamports / 1_000_000_000;
            }, 0);

            setResult({
                owner,
                accountCount: accounts.length,
                totalRecoverableSol,
                accounts,
            });
        } catch (scanError) {
            const message = scanError instanceof Error ? scanError.message : "Unknown scan error";
            setError(message);
            setResult(null);
        } finally {
            setIsScanning(false);
        }
    };

    return (
        <div className="p-6 space-y-6">
            <PageTitle title="Solana Account Scanner" subtitle="Scan a wallet for closeable token accounts and preview reclaimed SOL before closing." />

            <Card>
                <CardHeader>
                    <CardTitle>Wallet Scan</CardTitle>
                    <CardDescription>
                        Enter a wallet address. This tool only previews accounts with 0 token balance and does not sign or send transactions.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="space-y-2">
                        <p className="text-sm font-medium">Wallet Address</p>
                        <Input
                            id="wallet"
                            value={wallet}
                            onChange={(event) => setWallet(event.target.value)}
                            placeholder="e.g. 9WzDXw..."
                        />
                    </div>
                    <Button onClick={runScan} disabled={isScanning}>
                        {isScanning ? "Scanning..." : "Scan wallet"}
                    </Button>
                    <p className="text-xs text-muted-foreground">
                        RPC: {RPC_URL}
                    </p>
                    {error ? <p className="text-sm text-red-400">{error}</p> : null}
                </CardContent>
            </Card>

            {hasScanned && result ? (
                <Card>
                    <CardHeader>
                        <CardTitle>Close Account Preview</CardTitle>
                        <CardDescription>Potentially closeable SPL token accounts with estimated reclaimed rent.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="flex flex-wrap gap-3">
                            <Badge variant="secondary">Wallet: {result.owner}</Badge>
                            <Badge>{result.accountCount} closeable accounts</Badge>
                            <Badge variant="outline">Estimated reclaimed: {formatSol(result.totalRecoverableSol)} SOL</Badge>
                        </div>

                        {closeableAccounts.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No closeable token accounts were found.</p>
                        ) : (
                            <div className="space-y-3">
                                {closeableAccounts.map((account) => (
                                    <div key={account.pubkey} className="rounded-md border p-3">
                                        <div className="text-xs text-muted-foreground">Token Account</div>
                                        <div className="font-mono text-xs break-all">{account.pubkey}</div>
                                        <div className="mt-2 grid gap-1 text-xs md:grid-cols-2">
                                            <p>
                                                <span className="text-muted-foreground">Mint:</span> <span className="font-mono break-all">{account.mint}</span>
                                            </p>
                                            <p>
                                                <span className="text-muted-foreground">Rent (est.):</span> {formatSol(account.lamports / 1_000_000_000)} SOL
                                            </p>
                                            <p>
                                                <span className="text-muted-foreground">State:</span> {account.state}
                                            </p>
                                            <p>
                                                <span className="text-muted-foreground">Close authority:</span> {account.closeAuthority || "owner"}
                                            </p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>
            ) : null}
        </div>
    );
}
