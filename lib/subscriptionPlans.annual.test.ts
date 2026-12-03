import { describe, expect, it } from 'vitest'
import { planOffer } from './subscriptionPlans'

describe('planOffer', () => {
  it('monthly checks out the tier itself', () => {
    expect(planOffer('operational', 'monthly')).toEqual({
      productId: 'operational',
      price: 15,
      priceLabel: '$15/month',
      billingNote: 'Billed monthly',
    })
  })

  it('annual is a separate product at twelve monthly prices', () => {
    expect(planOffer('operational', 'annual')).toMatchObject({ productId: 'operational_annual', price: 180, priceLabel: '$180/year' })
    expect(planOffer('business', 'annual')).toMatchObject({
      productId: 'business_annual',
      price: 600,
      priceLabel: '$600/year',
      billingNote: 'Billed annually — $50/month',
    })
  })

  it('Enterprise has no self-serve offer', () => {
    expect(planOffer('enterprise', 'monthly')).toBeNull()
    expect(planOffer('enterprise', 'annual')).toBeNull()
  })
})
