import { Keypair, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';

/**
 * Wallet abstraction. v1.0 ships the zero-install embedded signer; Freighter /
 * Stellar Wallets Kit adapters can implement the same interface later.
 */
export interface WalletAdapter {
  readonly id: string;
  readonly label: string;
  getPublicKey(): Promise<string>;
  /** Sign an assembled transaction envelope (base64 XDR). Returns signed base64 XDR. */
  signTransaction(xdr: string, opts: { networkPassphrase: string; address?: string }): Promise<string>;
}

/** Keys generated in the browser and stored in localStorage (testnet demo only). */
export class LocalSignerAdapter implements WalletAdapter {
  readonly id = 'local';
  readonly label = 'Embedded signer';
  private readonly keypair: Keypair;

  constructor(secret: string) {
    this.keypair = Keypair.fromSecret(secret);
  }

  static random(): LocalSignerAdapter {
    return new LocalSignerAdapter(Keypair.random().secret());
  }

  static fromSecret(secret: string): LocalSignerAdapter {
    return new LocalSignerAdapter(secret);
  }

  async getPublicKey(): Promise<string> {
    return this.keypair.publicKey();
  }

  get secret(): string {
    return this.keypair.secret();
  }

  async signTransaction(xdr: string, opts: { networkPassphrase: string }): Promise<string> {
    const tx = TransactionBuilder.fromXDR(xdr, opts.networkPassphrase) as Transaction;
    tx.sign(this.keypair);
    return tx.toXDR();
  }
}
