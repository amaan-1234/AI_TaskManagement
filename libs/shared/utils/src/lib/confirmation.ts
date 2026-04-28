/**
 * Returns true when a chat message should execute a pending confirmable action
 * (update/delete). Balances natural replies ("yes please", "Yes.") vs false
 * positives ("yes change it to tomorrow").
 */
export function isConfirmationMessage(text: string): boolean {
  const t = text.trim();
  if (!t) return false;

  const lower = t.toLowerCase();

  // Reject "yes, but …" / "ok, don't …"
  if (/^(yes|yeah|yep|ok|okay|sure)\s+(but|however|don't|do not|never|cancel|stop)\b/i.test(lower)) {
    return false;
  }

  // Legacy exact single-line tokens
  if (/^(yes|confirm|ok|sure|go ahead|do it|proceed)$/i.test(t)) return true;
  if (/^y\s*[,.!?]*$/i.test(t)) return true;

  if (/^(affirmative|roger)\b/i.test(lower)) return true;
  if (/^ok\s*[,.]?\s*go ahead\b/i.test(lower)) return true;

  // Core affirmations with optional please/thanks or trailing punctuation only
  const core =
    /^(yes|yeah|yep|ok|okay|sure|confirm|confirmed|proceed)(\s+(please|thanks|thank you))?[\s,.!?]*$/i;
  if (core.test(t)) return true;

  if (/^(go ahead|do it)(\s+(please|thanks))?[\s,.!?]*$/i.test(lower)) return true;

  return false;
}
