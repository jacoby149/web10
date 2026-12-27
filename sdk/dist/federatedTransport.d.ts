/** Explicit destination dispatch, not approval or server authorization.
 * The owner must obtain consent before constructing an authenticated transport,
 * abort its signal on account/token/destination changes, and discard the instance.
 * No cookies, registration, token refresh, redirects or ambient-client fallback.
 */
export declare function nodeOrigin(value: string): string;
type Options = {
    approvedOrigin: string;
    credential: string | null;
    signal: AbortSignal;
    isCurrent: () => boolean;
    fetcher?: typeof fetch;
};
export declare function createFederatedTransport(options: Options): {
    origin: string;
    post: (action: string, body: Record<string, unknown>) => Promise<unknown>;
    dispose: () => void;
};
export {};
//# sourceMappingURL=federatedTransport.d.ts.map