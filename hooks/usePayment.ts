'use client'

import { useState } from 'react'
import { AuthManager } from '@/lib/authManager'
import { SERVICES } from '@/config/services'
import { loadSnap } from '@/lib/midtransSnap'
import { isMailProduct } from '@/lib/aivoryMail'

export type PaymentFetcher = (url: string, init?: RequestInit) => Promise<Response>

/**
 * Shared Midtrans purchase flow — one-time feature unlocks (ai_diagnostic/
 * ai_blueprint/ai_fullstack) and subscription tiers (operational/business)
 * both go through this. In dev, the backend returns a
 * mock_token_ and the purchase is confirmed immediately with no real charge;
 * in prod it opens the real Midtrans Snap modal.
 *
 * `fetcher` is how requests to the payments service are sent. It defaults to
 * `AuthManager.authenticatedFetch`, which every existing caller keeps using
 * unchanged; a page may pass its own (the Mail page passes `authedFetch`).
 */
export function usePayment(options: { fetcher?: PaymentFetcher } = {}) {
  const send: PaymentFetcher = options.fetcher ?? ((url, init) => AuthManager.authenticatedFetch(url, init))
  const [paymentLoading, setPaymentLoading] = useState(false)
  const [paymentError, setPaymentError] = useState<string | null>(null)
  // Applied promo code. Only ever sent as a code: the payments service derives
  // the discount itself, so nothing here can change what is charged.
  const [promoCode, setPromoCode] = useState('')

  // Production Snap with the payments service's own client key (lib/midtransSnap).
  const loadMidtransScript = loadSnap

  const finalizePurchase = async (
    orderId: string,
    userId: string,
    product: string,
    amount: number,
    productName: string,
    isMock: boolean
  ) => {
    try {
      const confirmResponse = await send(
        `${SERVICES.PAYMENTS}/api/v1/payments/confirm`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ order_id: orderId }),
        }
      )

      if (confirmResponse.ok) {
        setPaymentError(null)
        alert(
          isMock
            ? `✓ MOCK PAYMENT - Successfully purchased ${productName}!\n\n(This is a development simulation)`
            : `Successfully purchased ${productName}!`
        )
        window.location.reload()
      } else {
        setPaymentError('Payment confirmed but failed to process purchase')
      }
    } catch (err) {
      console.error('Error finalizing purchase:', err)
      setPaymentError("Payment succeeded but couldn't update account")
    }
  }

  const handlePayment = async (product: string, amount: number, productName: string) => {
    try {
      setPaymentLoading(true)
      setPaymentError(null)

      const user = AuthManager.getUser()
      if (!user?.email) throw new Error('User not authenticated')

      const userId = AuthManager.getUserId()
      if (!userId) throw new Error('User not authenticated')

      // Canonical 2026 tier ids. The pre-rebrand ids are still accepted so a
      // stale client bundle keeps working; avry-payments aliases them too.
      const isSubscription = [
        'operational', 'business', 'operational_annual', 'business_annual',
        'foundation', 'pro', 'acceleration',
      ].includes(product)
      const isOneTimePurchase = product.startsWith('ai_')
      const isCreditTopUp = product.startsWith('credits_')
      const isMail = isMailProduct(product)

      if (!isSubscription && !isOneTimePurchase && !isCreditTopUp && !isMail) {
        throw new Error('Unknown product type')
      }

      const response = await send(
        `${SERVICES.PAYMENTS}/api/v1/payments/midtrans/create`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // `amount` is intentionally not sent: the service prices the order.
          body: JSON.stringify({
            user_id: userId,
            product,
            customer_email: user.email,
            customer_first_name: user.company_name || 'Customer',
            custom_field1: `Purchase: ${productName}`,
            custom_field2: `User: ${user.email}`,
            promo_code: promoCode || undefined,
          }),
        }
      )

      if (!response.ok) {
        // A rejected promo code carries a customer-readable message.
        const body = await response.json().catch(() => null)
        const detail = body?.detail
        const message =
          typeof detail === 'string' ? detail : detail?.error
        throw new Error(message || `Backend error: ${response.status}`)
      }

      const data = await response.json()
      if (!data.success) throw new Error(data.error || 'Failed to create payment transaction')

      // A 100% promo: the service has already granted the order, so there is no
      // token and nothing to confirm.
      if (data.free) {
        alert(`${productName} is now active. Your promo code covered the full price.`)
        window.location.reload()
        return
      }

      if (!data.token) throw new Error('Payment gateway returned no token')

      if (data.token.startsWith('mock_token_')) {
        await finalizePurchase(data.order_id, userId, product, amount, productName, true)
        return
      }

      const scriptLoaded = await loadMidtransScript()
      if (!scriptLoaded || !(window as any).snap) {
        throw new Error('Failed to load payment gateway')
      }

      ;(window as any).snap.pay(data.token, {
        onSuccess: async () => {
          await finalizePurchase(data.order_id, userId, product, amount, productName, false)
        },
        onPending: () => setPaymentError('Payment pending. Please complete the process.'),
        onError: () => setPaymentError('Payment failed. Please try again.'),
        onClose: () => setPaymentError('Payment cancelled.'),
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An error occurred'
      setPaymentError(message)
      console.error('Payment error:', err)
    } finally {
      setPaymentLoading(false)
    }
  }

  return { handlePayment, paymentLoading, paymentError, setPaymentError, promoCode, setPromoCode }
}
