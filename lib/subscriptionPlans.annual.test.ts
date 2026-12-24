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

  it('annual is a separate product at twelve monthly prices less 10%', () => {
    expect(planOffer('operational', 'annual')).toMatchObject({ productId: 'operational_annual', price: 162, priceLabel: '$162/year', listPriceLabel: '$180', billingNote: 'Billed annually — $13.50/month' })
    expect(planOffer('business', 'annual')).toMatchObject({
      productId: 'business_annual',
      price: 540,
      priceLabel: '$540/year',
      listPriceLabel: '$600',
      billingNote: 'Billed annually — $45/month',
    })
  })

  it('Enterprise has no self-serve offer', () => {
    expect(planOffer('enterprise', 'monthly')).toBeNull()
    expect(planOffer('enterprise', 'annual')).toBeNull()
  })
})
