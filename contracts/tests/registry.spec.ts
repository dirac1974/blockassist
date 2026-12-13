// CONTRACT-005 registry program tests (SEC-F-010: the registry had none).

import * as anchor from '@coral-xyz/anchor';
import { Keypair, PublicKey } from '@solana/web3.js';
import { expect } from 'chai';
import { randomBytes } from 'crypto';
import { AnyProgram, airdrop, cpiEvents, expectError } from './helpers';

describe('registry', () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const registry = anchor.workspace.registry as AnyProgram;

  const assistant = Keypair.generate();
  const stranger = Keypair.generate();
  const profile = (owner: PublicKey) =>
    PublicKey.findProgramAddressSync([Buffer.from('assistant'), owner.toBuffer()], registry.programId)[0];

  before(async () => {
    for (const kp of [assistant, stranger]) await airdrop(provider, kp.publicKey);
  });

  const register = (signer: Keypair, hash: Buffer) =>
    registry.methods
      .registerAssistant([...hash])
      .accountsPartial({ assistant: signer.publicKey, profile: profile(signer.publicKey) })
      .signers([signer])
      .rpc();
  const update = (signer: Keypair, target: PublicKey, hash: Buffer, active: boolean) =>
    registry.methods
      .updateProfile([...hash], active)
      .accountsPartial({ assistant: signer.publicKey, profile: profile(target) })
      .signers([signer])
      .rpc();

  it('registers a profile (active, hash stored, AssistantRegistered emitted)', async () => {
    const hash = randomBytes(32);
    const sig = await register(assistant, hash);
    const prof = await registry.account.assistantProfile.fetch(profile(assistant.publicKey));
    expect((prof.assistant as PublicKey).equals(assistant.publicKey)).to.equal(true);
    expect(Buffer.from(prof.metadataHash as number[]).equals(hash)).to.equal(true);
    expect(prof.active).to.equal(true);
    expect((prof.registeredAt as anchor.BN).toNumber()).to.be.greaterThan(0);
    const events = await cpiEvents(provider, registry, sig);
    expect(events.map((e) => e.name)).to.deep.equal(['assistantRegistered']);
    expect((events[0].data.assistant as PublicKey).equals(assistant.publicKey)).to.equal(true);
  });

  it('a profile can be registered only once', async () => {
    await expectError(register(assistant, randomBytes(32)), 'already in use');
  });

  it('the owner updates hash and active flag (AssistantUpdated emitted)', async () => {
    const hash = randomBytes(32);
    const sig = await update(assistant, assistant.publicKey, hash, false);
    const prof = await registry.account.assistantProfile.fetch(profile(assistant.publicKey));
    expect(Buffer.from(prof.metadataHash as number[]).equals(hash)).to.equal(true);
    expect(prof.active).to.equal(false);
    const events = await cpiEvents(provider, registry, sig);
    expect(events.map((e) => e.name)).to.deep.equal(['assistantUpdated']);
    expect(events[0].data.active).to.equal(false);
    await update(assistant, assistant.publicKey, hash, true);
    expect((await registry.account.assistantProfile.fetch(profile(assistant.publicKey))).active).to.equal(true);
  });

  it('nobody else can update a profile (seeds derive from the signer: ConstraintSeeds)', async () => {
    await expectError(update(stranger, assistant.publicKey, randomBytes(32), false), 'ConstraintSeeds', 2006);
    expect((await registry.account.assistantProfile.fetch(profile(assistant.publicKey))).active).to.equal(true);
  });

  it('a stranger cannot register a profile for someone else (PDA is bound to the signer)', async () => {
    await expectError(
      registry.methods
        .registerAssistant([...randomBytes(32)])
        .accountsPartial({ assistant: stranger.publicKey, profile: profile(Keypair.generate().publicKey) })
        .signers([stranger])
        .rpc(),
      'ConstraintSeeds',
      2006,
    );
  });
});
