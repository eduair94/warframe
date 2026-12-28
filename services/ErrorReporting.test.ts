import { describe, expect, it } from '@jest/globals';
import { createReportGate, isExpectedError, reportError, scrubMessage } from './ErrorReporting';

describe('ErrorReporting', () => {
  it('lets each distinct error through once an hour, up to the cap', () => {
    const allow = createReportGate(2, 1000);
    expect(allow('a', 5000)).toBe(true);
    expect(allow('a', 5001)).toBe(false);
    expect(allow('b', 5002)).toBe(true);
    expect(allow('c', 5003)).toBe(false);
    expect(allow('a', 6001)).toBe(true);
  });

  it('removes credentials, query strings, e-mails and tokens', () => {
    expect(scrubMessage('connect mongodb://user:secret@10.0.0.1:27017/db failed')).toBe(
      'connect mongodb://[credentials]@10.0.0.1:27017/db failed'
    );
    expect(scrubMessage('GET https://x.test/a?key=1 for someone@mail.test')).toBe('GET https://x.test/a for [email]');
    const jwt = `${'a'.repeat(30)}.${'b'.repeat(30)}.${'c'.repeat(30)}`;
    expect(scrubMessage(`bad ${jwt}`)).toBe('bad [token]');
  });

  it('treats a missing item as an answer and a broken query as a failure', () => {
    expect(isExpectedError(new Error('Set not found: ash_prime_set'))).toBe(true);
    expect(isExpectedError(new Error('Not a set: forma'))).toBe(true);
    expect(isExpectedError(new Error('connection pool destroyed'))).toBe(false);
  });

  it('does nothing without a DSN', () => {
    expect(() => reportError(new Error('boom'), 'health')).not.toThrow();
  });
});
