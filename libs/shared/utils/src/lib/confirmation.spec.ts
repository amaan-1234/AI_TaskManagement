import { isConfirmationMessage } from './confirmation';

describe('isConfirmationMessage', () => {
  it('matches legacy exact tokens', () => {
    expect(isConfirmationMessage('yes')).toBe(true);
    expect(isConfirmationMessage('confirm')).toBe(true);
    expect(isConfirmationMessage('OK')).toBe(true);
    expect(isConfirmationMessage('sure')).toBe(true);
    expect(isConfirmationMessage('go ahead')).toBe(true);
    expect(isConfirmationMessage('do it')).toBe(true);
    expect(isConfirmationMessage('proceed')).toBe(true);
  });

  it('matches natural confirmations', () => {
    expect(isConfirmationMessage('yes please')).toBe(true);
    expect(isConfirmationMessage('Yes.')).toBe(true);
    expect(isConfirmationMessage('yeah')).toBe(true);
    expect(isConfirmationMessage('yep')).toBe(true);
    expect(isConfirmationMessage('okay')).toBe(true);
    expect(isConfirmationMessage('thank you')).toBe(false);
    expect(isConfirmationMessage('confirmed')).toBe(true);
    expect(isConfirmationMessage('affirmative')).toBe(true);
    expect(isConfirmationMessage('roger')).toBe(true);
    expect(isConfirmationMessage('ok go ahead')).toBe(true);
    expect(isConfirmationMessage('y')).toBe(true);
  });

  it('rejects negated or unrelated replies', () => {
    expect(isConfirmationMessage('yes but wait')).toBe(false);
    expect(isConfirmationMessage('yes however')).toBe(false);
    expect(isConfirmationMessage('ok cancel')).toBe(false);
    expect(isConfirmationMessage('')).toBe(false);
    expect(isConfirmationMessage('what tasks do I have')).toBe(false);
  });

  it('allows go ahead / do it with optional thanks', () => {
    expect(isConfirmationMessage('go ahead')).toBe(true);
    expect(isConfirmationMessage('go ahead please')).toBe(true);
    expect(isConfirmationMessage('do it')).toBe(true);
    expect(isConfirmationMessage('do it thanks')).toBe(true);
  });
});
