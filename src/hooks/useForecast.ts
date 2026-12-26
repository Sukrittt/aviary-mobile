import { useSyncExternalStore } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import * as SecureStore from 'expo-secure-store'
import { getForecast } from '@/src/api/forecast'
import { accessMode } from '@/src/api/accessMode'
import { isHidden } from '@/src/lib/features'
import { useBudgets } from './useBudgets'
import { useUser } from './useUser'

export const forecastKey = ['forecast'] as const

const PREF_KEY = 'mc-forecast-on'
const listeners = new Set<() => void>()
let on: boolean | null = null
let logoutSub: (() => void) | null = null

function readOn(): boolean {
  if (on === null) {
    try {
      on = SecureStore.getItem(PREF_KEY) === '1'
    } catch {
      on = false
    }
  }
  return on
}

/** Turns the month-end forecast on or off on this device (More → Features). */
export function setForecastOn(next: boolean) {
  on = next
  for (const fn of listeners) fn()
  ;(next ? SecureStore.setItemAsync(PREF_KEY, '1') : SecureStore.deleteItemAsync(PREF_KEY)).catch(() => {})
}

/**
 * Whether the month-end forecast shows, remembered on this device. Off until
 * turned on in Features. One shared value, so flipping it updates Home and
 * Insights at once.
 */
export function useForecastOn(): boolean {
  return useSyncExternalStore(
    (fn) => {
      // Once, for the app's life: the next account signed into on this device starts with it off again.
      if (!logoutSub) logoutSub = accessMode.subscribeLogout(() => setForecastOn(false))
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    readOn,
  )
}

/**
 * The month-end forecast. Off unless turned on in Features, and while Insights
 * is hidden there, since it's an insight. Keyed on the budgets query's last
 * fetch: every expense, budget and income write already refetches that.
 * Subscription and recurring-expense writes don't touch budgets, so those
 * invalidate `forecastKey` themselves.
 */
export function useForecast() {
  const user = useUser().data
  const forecastOn = useForecastOn()
  const hidden = !forecastOn || isHidden(user, 'insights')
  const budgetsAt = useBudgets().dataUpdatedAt
  const { data } = useQuery({
    queryKey: [...forecastKey, budgetsAt],
    queryFn: getForecast,
    enabled: !hidden,
    retry: 1,
    placeholderData: keepPreviousData,
  })
  // A disabled query keeps its cache, so turning it off must hide what it already loaded.
  return { data: hidden ? undefined : data }
}
