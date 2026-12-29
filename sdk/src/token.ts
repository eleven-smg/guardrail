import { BASE_FEE, Contract, Keypair, Transaction, TransactionBuilder, rpc, xdr } from '@stellar/stellar-sdk';

import { TESTNET } from './constants';
import { ContractRejection, parseErrorCode } from './errors';
import { scv, toNative } from './scval';

/** SEP-41 client for the Test USDC (TUSD) token (works with any SAC too). */
export class TokenClient {
  readonly server: rpc.Server;
  readonly contract: Contract;
  readonly networkPassphrase: string;
  private source: string;

  constructor(cfg: { tokenId: string; source: string; rpcUrl?: string; networkPassphrase?: string }) {
    this.server = new rpc.Server(cfg.rpcUrl ?? TESTNET.rpcUrl);
    this.contract = new Contract(cfg.tokenId);
    this.networkPassphrase = cfg.networkPassphrase ?? TESTNET.networkPassphrase;
    this.source = cfg.source;
  }

  setSource(source: string) {
    this.source = source;
  }

  private async read<T>(method: string, args: xdr.ScVal[]): Promise<T> {
    const account = await this.server.getAccount(this.source);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: this.networkPassphrase })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new ContractRejection(sim.error, parseErrorCode(sim.error), 'token');
    }
    return toNative<T>(sim.result?.retval);
  }

  balance(addr: string): Promise<bigint> {
    return this.read<bigint>('balance', [scv.addr(addr)]);
  }

  decimals(): Promise<number> {
    return this.read<number>('decimals', []);
  }

  symbol(): Promise<string> {
    return this.read<string>('symbol', []);
  }

  async prepare(method: string, args: xdr.ScVal[], source = this.source): Promise<Transaction> {
    const account = await this.server.getAccount(source);
    const op = this.contract.call(method, ...args);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: this.networkPassphrase })
      .addOperation(op)
      .setTimeout(180)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new ContractRejection(sim.error, parseErrorCode(sim.error), 'token');
    }
    const rpcAny = rpc as unknown as { assembleTransaction?: (t: Transaction, s: typeof sim) => TransactionBuilder };
    if (typeof rpcAny.assembleTransaction === 'function') {
      return rpcAny.assembleTransaction(tx, sim).build();
    }
    const fee = (BigInt(BASE_FEE) + BigInt(sim.minResourceFee ?? '0')).toString();
    return new TransactionBuilder(account, { fee, networkPassphrase: this.networkPassphrase })
      .addOperation(op)
      .setSorobanData(sim.transactionData.build())
      .setTimeout(180)
      .build();
  }

  prepareFaucet(to: string): Promise<Transaction> {
    return this.prepare('faucet', [scv.addr(to)], to);
  }

  prepareTransfer(from: string, to: string, amount: bigint): Promise<Transaction> {
    return this.prepare('transfer', [scv.addr(from), scv.addr(to), scv.i128(amount)], from);
  }

  async signAndSend(tx: Transaction, signer: Keypair) {
    tx.sign(signer);
    const res = await this.server.sendTransaction(tx);
    if (res.status === 'ERROR') {
      const raw = res.errorResult?.toXDR('base64') ?? 'submit failed';
      throw new ContractRejection(raw, parseErrorCode(raw), 'token');
    }
    const started = Date.now();
    while (Date.now() - started < 45_000) {
      const t = await this.server.getTransaction(res.hash);
      if (t.status === 'SUCCESS') return { hash: res.hash };
      if (t.status === 'FAILED') {
        const raw = t.resultXdr.toXDR('base64');
        throw new ContractRejection(raw, parseErrorCode(raw), 'token');
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    throw new Error(`faucet tx ${res.hash} not confirmed`);
  }
}
