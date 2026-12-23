import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Queue } from '../src/components/Queue';
import { RulingPanel, type RulingActions, type RulingPanelProps } from '../src/components/RulingPanel';
import type { SquadsExport } from '../src/lib/ruling';
import { DAY, makeCase, NOW, wallets } from './fixtures';

const REASON = 'The assistant delivered to the agreed address; photos match.';

function actions(over: Partial<RulingActions> = {}): RulingActions {
  return {
    record: vi.fn(async () => ({ ok: true as const, id: 7 })),
    signDirect: vi.fn(async () => 'SIG123'),
    attachSignature: vi.fn(async () => undefined),
    exportSquads: vi.fn(async (): Promise<SquadsExport> => ({ vault: wallets.mediator, recentBlockhash: 'x', instructions: [], messageBase58: 'MSGB58', transactionBase58: 'TXB58' })),
    ...over,
  };
}

function panel(over: Partial<RulingPanelProps> = {}) {
  const props: RulingPanelProps = {
    c: makeCase(),
    escrowStatus: 'Disputed',
    configMediator: wallets.mediator,
    mediatorIsOnCurve: true,
    connectedWallet: wallets.mediator,
    now: NOW,
    evidenceMismatch: false,
    evidenceCheck: { customer: 'match' },
    actions: actions(),
    ...over,
  };
  render(<RulingPanel {...props} />);
  return props;
}

const submit = () => screen.getByRole('button', { name: /Review and (sign|export)/ });

describe('RulingPanel', () => {
  it('refuses a party wallet with a clear message', async () => {
    panel({ connectedWallet: wallets.customer });
    await userEvent.click(screen.getByLabelText(/Refund customer/));
    await userEvent.type(screen.getByLabelText('reason'), REASON);
    expect(within(screen.getByLabelText('ruling refused')).getByText(/party to this case/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
  });

  it('refuses before the evidence deadline when a side has not submitted', async () => {
    panel({ c: makeCase({ evidenceDeadline: NOW + DAY }) });
    await userEvent.click(screen.getByLabelText(/Refund customer/));
    await userEvent.type(screen.getByLabelText('reason'), REASON);
    expect(screen.getByText(/Evidence window is open until/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
  });

  it('evidence mismatch needs an explicit acknowledgement', async () => {
    panel({ evidenceMismatch: true });
    await userEvent.click(screen.getByLabelText(/Release to assistant/));
    await userEvent.type(screen.getByLabelText('reason'), REASON);
    expect(submit()).toBeDisabled();
    await userEvent.click(screen.getByLabelText(/reviewed the evidence mismatch/));
    expect(submit()).toBeEnabled();
  });

  it('confirmation repeats amount and recipient, records the reason, then signs', async () => {
    const p = panel();
    await userEvent.click(screen.getByLabelText(/Refund customer/));
    await userEvent.type(screen.getByLabelText('reason'), REASON);
    await userEvent.click(submit());
    const dialog = screen.getByRole('dialog', { name: 'confirm ruling' });
    expect(dialog).toHaveTextContent('25.00 USDC');
    expect(dialog).toHaveTextContent('customer (refund)');
    expect(dialog).toHaveTextContent(wallets.customer);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm and sign' }));
    expect(p.actions.record).toHaveBeenCalledWith(expect.objectContaining({ refundCustomer: true, recipientWallet: wallets.customer, amountBase: '25000000', reason: REASON, route: 'direct' }));
    expect(p.actions.signDirect).toHaveBeenCalledWith(true);
    expect(p.actions.attachSignature).toHaveBeenCalledWith(7, 'SIG123');
    expect(await screen.findByText('SIG123')).toBeInTheDocument();
  });

  it('does not sign when the rulings table is missing and names the migration', async () => {
    const a = actions({ record: vi.fn(async () => ({ ok: false as const, missingTable: true, message: 'relation does not exist' })) });
    panel({ actions: a });
    await userEvent.click(screen.getByLabelText(/Release to assistant/));
    await userEvent.type(screen.getByLabelText('reason'), REASON);
    await userEvent.click(submit());
    await userEvent.click(screen.getByRole('button', { name: 'Confirm and sign' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/mediator_rulings\.sql/);
    expect(a.signDirect).not.toHaveBeenCalled();
  });

  it('defaults to Squads export for an off-curve mediator and never signs', async () => {
    const p = panel({ mediatorIsOnCurve: false, connectedWallet: null });
    await userEvent.click(screen.getByLabelText(/Release to assistant/));
    await userEvent.type(screen.getByLabelText('reason'), REASON);
    await userEvent.click(submit());
    expect(screen.getByRole('dialog')).toHaveTextContent('assistant (release)');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm and export' }));
    expect(await screen.findByLabelText('squads message')).toHaveValue('MSGB58');
    expect(p.actions.exportSquads).toHaveBeenCalledWith(false);
    expect(p.actions.signDirect).not.toHaveBeenCalled();
  });
});

describe('Queue', () => {
  it('sorts by ruling deadline and toggles', async () => {
    const late = makeCase({ escrow: 'L'.repeat(32), rulingDeadline: NOW + 5 * DAY });
    const soon = makeCase({ escrow: 'S'.repeat(32), rulingDeadline: NOW + 1 * DAY });
    render(<Queue cases={[late, soon]} now={NOW} source="test" loading={false} error={null} onOpen={() => {}} onRefresh={() => {}} />);
    const order = () => screen.getAllByTestId('queue-row').map((r) => r.getAttribute('data-escrow')![0]).join('');
    expect(order()).toBe('SL');
    expect(screen.getAllByText(/rule within/)[0]).toHaveTextContent('rule within 1d 0h');
    await userEvent.click(screen.getByLabelText('sort by Ruling deadline'));
    expect(order()).toBe('LS');
  });
});
