import { describe, expect, it } from 'vitest'
import {
  expiryLabel,
  formatUsd,
  isMailProduct,
  localPartMessage,
  mailAddress,
  mailAssistantPriceLabel,
  mailExtraOffers,
  mailPlanPriceLabel,
  ownDomainUrl,
  parseMailStatus,
  passwordMessage,
  quotaLabel,
  quotaPercent,
  refusalMessage,
  validateLocalPart,
  validatePassword,
} from './aivoryMail'

describe('Mail prices come from lib/tiers', () => {
  it('labels the plan, the extras and the assistant', () => {
    expect(mailPlanPriceLabel()).toBe('$15/year')
    expect(mailAssistantPriceLabel()).toBe('$5/month')
    expect(mailExtraOffers().map((o) => [o.productId, o.title, o.priceLabel])).toEqual([
      ['mail_extra_1', '+1 mailbox', '$0.50/year'],
      ['mail_extra_5', '+5 mailboxes', '$2/year'],
      ['mail_extra_10', '+10 mailboxes', '$5/year'],
    ])
  })

  it('formats cents only when there are cents', () => {
    expect(formatUsd(2)).toBe('$2')
    expect(formatUsd(0.5)).toBe('$0.50')
  })

  it('recognises exactly the Mail product ids', () => {
    for (const id of ['mail_annual', 'mail_assistant', 'mail_extra_1', 'mail_extra_5', 'mail_extra_10']) {
      expect(isMailProduct(id)).toBe(true)
    }
    for (const id of ['mail_extra_2', 'operational', 'ai_fullstack', '']) expect(isMailProduct(id)).toBe(false)
  })
})

describe('validateLocalPart', () => {
  it('accepts ordinary names, ignoring case and spaces around', () => {
    for (const ok of ['budi', 'Budi.Santoso', '  rina_w ', 'a-b-c', 'user123']) expect(validateLocalPart(ok)).toBeNull()
  })

  it('names the first problem', () => {
    expect(validateLocalPart('  ')).toBe('empty')
    expect(validateLocalPart('ab')).toBe('too_short')
    expect(validateLocalPart('a'.repeat(31))).toBe('too_long')
    expect(validateLocalPart('bud i')).toBe('characters')
    expect(validateLocalPart('budi@x')).toBe('characters')
    expect(validateLocalPart('.budi')).toBe('edges')
    expect(validateLocalPart('budi-')).toBe('edges')
    expect(validateLocalPart('bu..di')).toBe('double_dot')
  })

  it('refuses role and system names', () => {
    for (const n of ['admin', 'Postmaster', 'abuse', 'no-reply']) expect(validateLocalPart(n)).toBe('reserved')
  })

  it('has a readable message for every problem', () => {
    expect(localPartMessage('reserved')).toMatch(/reserved/)
    expect(localPartMessage('too_short')).toMatch(/3/)
  })

  it('builds the full address in lowercase', () => {
    expect(mailAddress(' Budi ')).toBe('budi@aivorymail.com')
  })
})

describe('refusalMessage', () => {
  it('explains a taken name, from the code or from 409', () => {
    expect(refusalMessage({ status: 409 })).toMatch(/already taken/)
    expect(refusalMessage({ status: 400, code: 'taken' })).toMatch(/already taken/)
  })

  it('explains a forbidden name', () => {
    expect(refusalMessage({ status: 400, code: 'reserved' })).toMatch(/reserved/)
    expect(refusalMessage({ status: 422, code: 'forbidden_name' })).toMatch(/reserved/)
  })

  it('explains missing plan, full quota and expired session', () => {
    expect(refusalMessage({ status: 402 })).toMatch(/Buy the Mail plan/)
    expect(refusalMessage({ status: 400, code: 'quota_exceeded' })).toMatch(/Add more mailboxes/)
    expect(refusalMessage({ status: 401 })).toMatch(/Sign in again/)
  })

  it('keeps the server wording for a 409 that is not about a taken name', () => {
    expect(refusalMessage({ status: 409, message: 'Mailbox limit reached for this plan.' })).toBe('Mailbox limit reached for this plan.')
    expect(refusalMessage({ status: 409, message: 'taken' })).toMatch(/already taken/)
  })

  it('falls back to the server wording, then a generic line', () => {
    expect(refusalMessage({ status: 500, message: 'Mail is busy' })).toBe('Mail is busy')
    expect(refusalMessage({ status: 500 })).toMatch(/Try again/)
  })
})

describe('status', () => {
  it('parses a full answer and drops malformed addresses', () => {
    const s = parseMailStatus({
      active: true,
      expires_at: '2027-12-06T00:00:00Z',
      quota: { used: 2, total: 15 },
      addresses: [{ address: 'a@aivorymail.com' }, { nope: 1 }, { address: 'old@aivorymail.com', alias: true }],
      assistant_active: true,
    })
    expect(s?.addresses).toEqual([
      { address: 'a@aivorymail.com', alias: false },
      { address: 'old@aivorymail.com', alias: true },
    ])
    expect(s?.quota).toEqual({ used: 2, total: 15 })
  })

  it('treats junk as no status and a bare object as an inactive plan', () => {
    expect(parseMailStatus(null)).toBeNull()
    expect(parseMailStatus('x')).toBeNull()
    expect(parseMailStatus({})).toEqual({
      active: false, expires_at: null, quota: { used: 0, total: 0 }, addresses: [], assistant_active: false,
    })
  })

  it('labels and measures quota', () => {
    expect(quotaLabel({ used: 3, total: 15 })).toBe('3 of 15 mailboxes used')
    expect(quotaPercent({ used: 3, total: 15 })).toBe(20)
    expect(quotaPercent({ used: 20, total: 15 })).toBe(100)
    expect(quotaPercent({ used: 0, total: 0 })).toBe(0)
  })

  it('labels the end date and warns when close', () => {
    const now = new Date('2026-12-06T00:00:00Z')
    expect(expiryLabel('2027-12-06T00:00:00Z', now)).toBe('December 6, 2027')
    expect(expiryLabel('2026-12-16T00:00:00Z', now)).toBe('December 16, 2026 (10 days left)')
    expect(expiryLabel('2026-12-01T00:00:00Z', now)).toBe('Expired on December 1, 2026')
    expect(expiryLabel(null, now)).toBe('—')
    expect(expiryLabel('garbage', now)).toBe('—')
  })
})

describe('own domain link', () => {
  it('joins without doubling slashes', () => {
    expect(ownDomainUrl('https://mail.aivory.uk/')).toBe('https://mail.aivory.uk/inbox#domains')
  })
})

describe('validatePassword', () => {
  it('accepts 8 to 128 characters that match', () => {
    expect(validatePassword('abcdefgh', 'abcdefgh', 'budi')).toBeNull()
    expect(validatePassword('a'.repeat(128), 'a'.repeat(128), 'budi')).toBeNull()
  })

  it('rejects too short and too long', () => {
    expect(validatePassword('abcdefg', 'abcdefg', 'budi')).toBe('too_short')
    expect(validatePassword('', '', 'budi')).toBe('too_short')
    expect(validatePassword('a'.repeat(129), 'a'.repeat(129), 'budi')).toBe('too_long')
  })

  it('rejects a confirmation that differs, including by case or a space', () => {
    expect(validatePassword('abcdefgh', 'abcdefgH', 'budi')).toBe('mismatch')
    expect(validatePassword('abcdefgh', 'abcdefgh ', 'budi')).toBe('mismatch')
  })

  it('rejects a password of only spaces', () => {
    expect(validatePassword('        ', '        ', 'budi')).toBe('blank')
  })

  it('does not trim: spaces count toward length and are kept', () => {
    expect(validatePassword('       a', '       a', 'budi')).toBeNull()
  })

  it('rejects a password equal to the address name, ignoring case', () => {
    expect(validatePassword('budisantoso', 'budisantoso', 'Budisantoso')).toBe('same_as_name')
    expect(validatePassword('BUDISANTOSO', 'BUDISANTOSO', 'budisantoso')).toBe('same_as_name')
    expect(validatePassword('budi.s@aivorymail.com', 'budi.s@aivorymail.com', 'budi.s')).toBe('same_as_name')
    expect(validatePassword('budisantoso1', 'budisantoso1', 'budisantoso')).toBeNull()
  })

  it('checks length before match, and match before name', () => {
    expect(validatePassword('short', 'other', 'short')).toBe('too_short')
    expect(validatePassword('budisantoso', 'budisantosX', 'budisantoso')).toBe('mismatch')
  })

  it('has a message for every problem', () => {
    for (const p of ['too_short', 'too_long', 'blank', 'mismatch', 'same_as_name'] as const) {
      expect(passwordMessage(p).length).toBeGreaterThan(10)
    }
  })

  it('explains a password the server refuses', () => {
    expect(refusalMessage({ status: 400, code: 'weak_password' })).toMatch(/8 to 128/)
  })
})
