// CONTRACT-005 admin model tests: initialize_config gating (SEC-F-010), two-step admin transfer
// with events (SEC-F-002), admin != mediator (SEC-F-003).
//
// The initialize_config negatives need configs that do not exist yet, so they run in a mocha ROOT
// hook (a top-level `before`), which runs before every suite and therefore before any
// setupProtocol() call. Their outcomes are asserted by the tests below.

import * as anchor from '@coral-xyz/anchor';
import { createMint } from '@solana/spl-token';
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import { expect } from 'chai';
import {
  AnyProgram,
  CONFIG_PROGRAMS,
  ConfigProgram,
  Programs,
  pda,
  airdrop,
  setupProtocol,
  setMediator,
  cpiEvents,
  expectError,
  workspacePrograms,
  juryApprover,
  mediator,
} from './helpers';

const initOutcomes: Record<string, Promise<void>> = {};

function initArgs(program: ConfigProgram, admin: PublicKey, other: PublicKey): PublicKey[] {
  if (program === 'marketplace' || program === 'dispute' || program === 'jury') return [admin, other];
  return [admin];
}

function initIx(p: AnyProgram, program: ConfigProgram, authority: PublicKey, usdcMint: PublicKey, args: PublicKey[], programData?: PublicKey) {
  const call = p.methods.initializeConfig(...args).accountsPartial({
    authority,
    config: pda.config(p.programId),
    usdcMint,
    program: p.programId,
    programData: programData ?? pda.programData(p.programId),
    systemProgram: SystemProgram.programId,
  });
  // The first approver signs too.
  return program === 'jury' ? call.accountsPartial({ approver: juryApprover.publicKey }).signers([juryApprover]) : call;
}

// Root hook: runs once before all suites in the run, while no config exists.
before(async () => {
  const provider = anchor.AnchorProvider.env();
  const p = workspacePrograms();
  const wallet = (provider.wallet as anchor.Wallet).payer;
  const stranger = Keypair.generate();
  await airdrop(provider, stranger.publicKey);
  const mint = await createMint(provider.connection, wallet, wallet.publicKey, null, 6);
  const other = Keypair.generate().publicKey;

  for (const program of CONFIG_PROGRAMS) {
    const prog = p[program];
    // A signer that is not the upgrade authority.
    initOutcomes[`${program}:stranger`] = initIx(prog, program, stranger.publicKey, mint, initArgs(program, stranger.publicKey, other))
      .signers([stranger])
      .rpc()
      .then(() => undefined);
    // The real authority, but another program's ProgramData account.
    const foreign = program === 'escrow' ? p.marketplace.programId : p.escrow.programId;
    initOutcomes[`${program}:foreignProgramData`] = initIx(prog, program, wallet.publicKey, mint, initArgs(program, wallet.publicKey, other), pda.programData(foreign))
      .rpc()
      .then(() => undefined);
    // The real authority with a default (zero) admin.
    initOutcomes[`${program}:defaultAdmin`] = initIx(prog, program, wallet.publicKey, mint, initArgs(program, PublicKey.default, other))
      .rpc()
      .then(() => undefined);
  }
  initOutcomes['jury:defaultOperator'] = initIx(p.jury, 'jury', wallet.publicKey, mint, [wallet.publicKey, PublicKey.default])
    .rpc()
    .then(() => undefined);
  // The approver as operator, and as admin.
  const [approver, ownOperator] = [juryApprover.publicKey, Keypair.generate().publicKey];
  for (const [name, args] of Object.entries({ operator: [wallet.publicKey, approver], admin: [approver, ownOperator] }))
    initOutcomes[`jury:approverIs:${name}`] = initIx(p.jury, 'jury', wallet.publicKey, mint, args)
      .rpc()
      .then(() => undefined);
  // An approver who does not sign.
  const unsigned = await initIx(p.jury, 'jury', wallet.publicKey, mint, [wallet.publicKey, ownOperator]).instruction();
  for (const key of unsigned.keys) if (key.pubkey.equals(approver)) key.isSigner = false;
  initOutcomes['jury:unsignedApprover'] = provider.sendAndConfirm(new anchor.web3.Transaction().add(unsigned)).then(() => undefined);
  // SEC-F-003 at init: admin == mediator.
  initOutcomes['dispute:adminIsMediator'] = initIx(p.dispute, 'dispute', wallet.publicKey, mint, [wallet.publicKey, wallet.publicKey])
    .rpc()
    .then(() => undefined);
  // rides counts whole cents, which only works with the 6 decimals of USDC.
  for (const decimals of [2, 9]) {
    const wrong = await createMint(provider.connection, wallet, wallet.publicKey, null, decimals);
    initOutcomes[`rides:${decimals}decimals`] = initIx(p.rides, 'rides', wallet.publicKey, wrong, [wallet.publicKey])
      .rpc()
      .then(() => undefined);
  }
  // Settle every attempt before any suite runs (each promise is asserted below).
  await Promise.all(Object.values(initOutcomes).map((o) => o.catch(() => undefined)));
});

const ERR: Record<ConfigProgram, { unauthorized: number; invalidKey: number }> = {
  escrow: { unauthorized: 6001, invalidKey: 6011 },
  marketplace: { unauthorized: 6004, invalidKey: 6010 },
  collateral: { unauthorized: 6001, invalidKey: 6009 },
  dispute: { unauthorized: 6002, invalidKey: 6010 },
  rides: { unauthorized: 6001, invalidKey: 6011 },
  jury: { unauthorized: 6000, invalidKey: 6001 },
};

describe('admin model', () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const p: Programs = workspacePrograms();
  const admin = provider.wallet.publicKey;
  const next = Keypair.generate();
  const stranger = Keypair.generate();

  before(async () => {
    await setupProtocol(provider);
    for (const kp of [next, stranger]) await airdrop(provider, kp.publicKey);
  });

  describe('initialize_config (SEC-F-010)', () => {
    for (const program of CONFIG_PROGRAMS) {
      it(`${program}: refused for a signer that is not the upgrade authority`, async () => {
        await expectError(initOutcomes[`${program}:stranger`], 'Unauthorized', ERR[program].unauthorized);
      });
      it(`${program}: refused with another program's ProgramData account`, async () => {
        await expectError(initOutcomes[`${program}:foreignProgramData`], 'Unauthorized', ERR[program].unauthorized);
      });
      it(`${program}: refused with a default admin`, async () => {
        await expectError(initOutcomes[`${program}:defaultAdmin`], 'InvalidKey', ERR[program].invalidKey);
      });
    }
    it('dispute: refused when admin == mediator (SEC-F-003)', async () => {
      await expectError(initOutcomes['dispute:adminIsMediator'], 'AdminIsMediator', 6014);
    });
    it('jury: refused with a default operator', async () => {
      await expectError(initOutcomes['jury:defaultOperator'], 'InvalidKey', ERR.jury.invalidKey);
    });
    it('jury: refused when the approver is also the operator or the admin', async () => {
      for (const role of ['operator', 'admin']) await expectError(initOutcomes[`jury:approverIs:${role}`], 'ApproverNotSeparate', 6025);
    });
    it('jury: refused without the signature of the first approver', async () => {
      await expectError(initOutcomes['jury:unsignedApprover'], 'AccountNotSigner', 3010);
    });
    it('rides: refused with a mint that does not have 6 decimals', async () => {
      for (const decimals of [2, 9]) await expectError(initOutcomes[`rides:${decimals}decimals`], 'WrongDecimals', 6016);
    });
    it('every config was then initialised by the upgrade authority with the wallet as admin, unpaused', async () => {
      for (const program of CONFIG_PROGRAMS) {
        const name = `${program}Config`;
        const cfg = await p[program].account[name].fetch(pda.config(p[program].programId));
        expect((cfg.admin as PublicKey).equals(admin), `${program} admin`).to.equal(true);
        expect((cfg.pendingAdmin as PublicKey).equals(PublicKey.default), `${program} pending`).to.equal(true);
        if (program !== 'jury') expect(cfg.paused, `${program} paused`).to.equal(false);
      }
    });
  });

  function propose(program: ConfigProgram, signer: PublicKey, newAdmin: PublicKey, signers: Keypair[] = []) {
    return p[program].methods
      .proposeAdmin(newAdmin)
      .accountsPartial({ admin: signer, config: pda.config(p[program].programId) })
      .signers(signers)
      .rpc();
  }
  function accept(program: ConfigProgram, signer: Keypair | null) {
    const call = p[program].methods
      .acceptAdmin()
      .accountsPartial({ newAdmin: signer ? signer.publicKey : admin, config: pda.config(p[program].programId) });
    return signer ? call.signers([signer]).rpc() : call.rpc();
  }
  const config = (program: ConfigProgram) => p[program].account[`${program}Config`].fetch(pda.config(p[program].programId));

  describe('two-step admin transfer (SEC-F-002)', () => {
    for (const program of CONFIG_PROGRAMS) {
      it(`${program}: only the admin proposes, only the proposed key accepts, events on both steps`, async () => {
        const { unauthorized } = ERR[program];
        await expectError(propose(program, stranger.publicKey, stranger.publicKey, [stranger]), 'Unauthorized', unauthorized);

        const proposeSig = await propose(program, admin, next.publicKey);
        const proposed = await cpiEvents(provider, p[program], proposeSig);
        expect(proposed.map((e) => e.name)).to.deep.equal(['adminProposed']);
        expect((proposed[0].data.admin as PublicKey).equals(admin)).to.equal(true);
        expect((proposed[0].data.proposed as PublicKey).equals(next.publicKey)).to.equal(true);
        expect((await config(program)).admin.equals(admin)).to.equal(true);

        await expectError(accept(program, stranger), 'Unauthorized', unauthorized);
        const acceptSig = await accept(program, next);
        const changed = await cpiEvents(provider, p[program], acceptSig);
        expect(changed.map((e) => e.name)).to.deep.equal(['adminChanged']);
        expect((changed[0].data.previous as PublicKey).equals(admin)).to.equal(true);
        expect((changed[0].data.admin as PublicKey).equals(next.publicKey)).to.equal(true);
        let cfg = await config(program);
        expect(cfg.admin.equals(next.publicKey)).to.equal(true);
        expect(cfg.pendingAdmin.equals(PublicKey.default)).to.equal(true);

        // The old admin has lost every admin action; the new one hands the role back.
        await expectError(propose(program, admin, admin), 'Unauthorized', unauthorized);
        await propose(program, next.publicKey, admin, [next]);
        await accept(program, null);
        cfg = await config(program);
        expect(cfg.admin.equals(admin)).to.equal(true);
      });

      it(`${program}: a default proposal cancels a pending transfer`, async () => {
        await propose(program, admin, next.publicKey);
        await propose(program, admin, PublicKey.default);
        await expectError(accept(program, next), 'Unauthorized', ERR[program].unauthorized);
        expect((await config(program)).admin.equals(admin)).to.equal(true);
      });
    }

    it('dispute set_admin and marketplace set_admin no longer exist (single-step transfer removed)', () => {
      expect(p.dispute.idl.instructions.map((i: { name: string }) => i.name)).to.not.include('setAdmin');
      expect(p.marketplace.idl.instructions.map((i: { name: string }) => i.name)).to.not.include('setAdmin');
    });
  });

  describe('dispute: admin != mediator (SEC-F-003)', () => {
    it('set_mediator refuses the admin and a pending admin; MediatorChanged carries both keys', async () => {
      await expectError(setMediator(p, provider, admin), 'AdminIsMediator', 6014);
      await propose('dispute', admin, next.publicKey);
      try {
        await expectError(setMediator(p, provider, next.publicKey), 'AdminIsMediator', 6014);
      } finally {
        await propose('dispute', admin, PublicKey.default);
      }
      const other = Keypair.generate().publicKey;
      const sig = await p.dispute.methods
        .setMediator(other)
        .accountsPartial({ admin, config: pda.config(p.dispute.programId) })
        .rpc();
      try {
        const events = await cpiEvents(provider, p.dispute, sig);
        expect(events.map((e) => e.name)).to.deep.equal(['mediatorChanged']);
        expect((events[0].data.previous as PublicKey).equals(mediator.publicKey)).to.equal(true);
        expect((events[0].data.mediator as PublicKey).equals(other)).to.equal(true);
      } finally {
        await setMediator(p, provider, mediator.publicKey);
      }
    });

    it('propose_admin refuses the mediator', async () => {
      await expectError(propose('dispute', admin, mediator.publicKey), 'AdminIsMediator', 6014);
    });
  });

  it('marketplace: set_fee_treasury emits FeeTreasuryChanged', async () => {
    const cfg = await config('marketplace');
    const other = Keypair.generate().publicKey;
    const set = (key: PublicKey) =>
      p.marketplace.methods.setFeeTreasury(key).accountsPartial({ admin, config: pda.config(p.marketplace.programId) }).rpc();
    const sig = await set(other);
    try {
      const events = await cpiEvents(provider, p.marketplace, sig);
      expect(events.map((e) => e.name)).to.deep.equal(['feeTreasuryChanged']);
      expect((events[0].data.previous as PublicKey).equals(cfg.feeTreasury)).to.equal(true);
      expect((events[0].data.feeTreasury as PublicKey).equals(other)).to.equal(true);
    } finally {
      await set(cfg.feeTreasury);
    }
  });
});
