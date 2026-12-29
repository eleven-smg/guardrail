import { describe, it, expect } from 'vitest'
import { ContractRejection, parseErrorCode, explainError, CONTRACT_ERRORS, TOKEN_ERRORS } from '../src/errors'

describe('CONTRACT_ERRORS', () => {
  it('has exactly 24 codes', () => {
    expect(Object.keys(CONTRACT_ERRORS).length).toBe(24)
  })
  it('each entry has non-empty name/message/hint', () => {
    for (const [code, info] of Object.entries(CONTRACT_ERRORS)) {
      expect(info.name).toMatch(/^.+$/)
      expect(info.message).toMatch(/^.+$/)
      expect(info.hint).toMatch(/^.+$/)
    }
  })
  it('codes are 1-24', () => {
    const keys = Object.keys(CONTRACT_ERRORS).map(Number).sort((a, b) => a - b)
    expect(keys).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24])
  })
})

describe('ContractRejection', () => {
  it('constructs with code 11', () => {
    const rej = new ContractRejection('raw', 11)
    expect(rej.code).toBe(11)
    expect(rej.name).toBe('OverPerTxCap')
    expect(rej.message).toBe('Over the per-purchase cap')
    expect(rej.hint).toMatch(/per-purchase cap/)
    expect(rej.raw).toBe('raw')
  })
  it('constructs with omitted code defaults to 0', () => {
    const rej = new ContractRejection('raw')
    expect(rej.code).toBe(0)
    expect(rej.name).toBe('Rejected')
  })
  it('constructs with unknown code 99', () => {
    const rej = new ContractRejection('raw', 99)
    expect(rej.code).toBe(99)
    expect(rej.name).toBe('Rejected')
  })
  it('is instanceof Error', () => {
    const rej = new ContractRejection('raw', 5)
    expect(rej instanceof Error).toBe(true)
  })
  it('toJSON returns exact shape', () => {
    const rej = new ContractRejection('raw', 13)
    const json = rej.toJSON()
    // hint includes trailing period per the source
    expect(json).toEqual({ code: 13, name: 'MerchantNotAllowed', message: 'Merchant not on the allowlist', hint: 'This policy only works at approved merchants.', raw: 'raw', namespace: 'guardrail' })
  })
  it('token namespace maps code 3 to TUSD insufficient balance, not Guardrail PlanNotFound', () => {
    const rej = new ContractRejection('HostError: Error(Contract, #3)', 3, 'token')
    expect(rej.name).toBe('TokenInsufficientBalance')
    expect(rej.message).toMatch(/TUSD/)
    expect(rej.namespace).toBe('token')
  })
  it('explainError accepts token namespace and maps faucet cooldown #5', () => {
    const result = explainError('Error(Contract, #5)', 'token')
    expect(result.name).toBe('FaucetCooldown')
    expect(result.message).toMatch(/cooldown/i)
  })
})

describe('TOKEN_ERRORS', () => {
  it('has 6 token error codes with non-empty fields', () => {
    expect(Object.keys(TOKEN_ERRORS).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6])
    for (const info of Object.values(TOKEN_ERRORS)) {
      expect(info.name).toMatch(/^.+$/)
      expect(info.message).toMatch(/^.+$/)
      expect(info.hint).toMatch(/^.+$/)
    }
  })
})

describe('parseErrorCode', () => {
  it('extracts #11 from "HostError: Error(Contract, #11)"', () => {
    expect(parseErrorCode('HostError: Error(Contract, #11)')).toBe(11)
  })
  it('extracts #24 from "Error(Contract, #24)"', () => {
    expect(parseErrorCode('Error(Contract, #24)')).toBe(24)
  })
  it('extracts #7 from "Error(Contract,   #7)"', () => {
    expect(parseErrorCode('Error(Contract,   #7)')).toBe(7)
  })
  it('returns undefined for plain Error(Auth)', () => {
    expect(parseErrorCode('Error(Auth, InvalidAction)')).toBeUndefined()
  })
  it('returns undefined for empty string', () => {
    expect(parseErrorCode('')).toBeUndefined()
  })
  it('returns undefined for undefined', () => {
    expect(parseErrorCode(undefined)).toBeUndefined()
  })
  it('returns undefined for null', () => {
    expect(parseErrorCode(null)).toBeUndefined()
  })
  it('extracts #3 from embedded "xError(Contract, #3)y"', () => {
    expect(parseErrorCode('xError(Contract, #3)y')).toBe(3)
  })
  it('returns undefined for non-matching string', () => {
    expect(parseErrorCode('some random text')).toBeUndefined()
  })
})

describe('explainError', () => {
  it('coded input returns mapped fields', () => {
    const result = explainError('Error(Contract, #11)')
    expect(result.code).toBe(11)
    expect(result.name).toBe('OverPerTxCap')
    expect(result.hint).toMatch(/per-purchase cap/)
  })
  it('unknown code #99 returns defaults (generic message)', () => {
    const result = explainError('Error(Contract, #99)')
    expect(result.code).toBe(99)
    expect(result.name).toBe('Rejected')
    // default message for unknown coded error
    expect(result.message).toMatch(/Transaction would be rejected/)
  })
  it('Error(Auth, ...) returns code 0, AuthError', () => {
    const result = explainError('Error(Auth, InvalidAction)')
    expect(result.code).toBe(0)
    expect(result.name).toBe('AuthError')
    expect(result.message).toBe('Signature check failed')
  })
  it('"Policy not found" maps to AccountNotFound (code 0) per regex', () => {
    // explainError maps /not found/i to AccountNotFound, not PolicyNotFound
    const result = explainError('Policy not found')
    expect(result.code).toBe(0)
    expect(result.name).toBe('AccountNotFound')
  })
  it('"accountNotFound" maps to AccountNotFound', () => {
    const result = explainError('accountNot found')
    expect(result.code).toBe(0)
    expect(result.name).toBe('AccountNotFound')
  })
  it('"network timeout" returns RpcError', () => {
    const result = explainError('network timeout')
    expect(result.code).toBe(0)
    expect(result.name).toBe('RpcError')
    expect(result.raw).toBe('network timeout')
  })
  it('message is the contract error message for known codes', () => {
    const result = explainError('Error(Contract, #5)')
    expect(result.code).toBe(5)
    expect(result.name).toBe('InvalidAmount')
    expect(result.message).toBe('Invalid amount')
  })
  it('201-char raw does not artificially slice message for known codes', () => {
    const longRaw = 'x'.repeat(201)
    const result = explainError(`Error(Contract, #5) ${longRaw}`)
    // For coded errors, message is the contract error message, not artificially sliced
    expect(result.code).toBe(5)
    expect(result.name).toBe('InvalidAmount')
    // Message is 'Invalid amount' (14 chars)
    expect(result.message).toBe('Invalid amount')
    // raw is 'Error(Contract, #5) ' + 201 x's = 22 + 201 = 223
    expect(result.raw).toHaveLength(20 + 201)
  })
  it('undefined returns RpcError with "Unknown error"', () => {
    const result = explainError(undefined)
    expect(result.code).toBe(0)
    expect(result.name).toBe('RpcError')
    expect(result.message).toBe('Unknown error')
    expect(result.raw).toBe('Unknown error')
  })
  it('null returns RpcError with "Unknown error"', () => {
    const result = explainError(null)
    expect(result.code).toBe(0)
    expect(result.name).toBe('RpcError')
    expect(result.message).toBe('Unknown error')
    expect(result.raw).toBe('Unknown error')
  })
})