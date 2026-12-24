// What the other adapters need from a wallet service. Never given to screens.
// Today only the stand-in exists. A real service (its account is the owner's to open) becomes a second implementation.
export interface Wallet {
  address(): string; // base58 public key
  sign(message: Uint8Array): Promise<Uint8Array>; // ed25519, 64 bytes
}

export interface WalletService {
  /** The same person always gets the same wallet from a real service. The stand-in can promise that on this phone only. */
  open(accountId: string): Promise<Wallet>;
  /** True for the stand-in: its keys lie in this phone's ordinary storage. Never for real money. */
  readonly testOnly: boolean;
}
