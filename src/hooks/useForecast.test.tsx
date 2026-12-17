import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react-native'
import * as SecureStore from 'expo-secure-store'
import { getForecast } from '@/src/api/forecast'
import { setForecastOn, useForecast } from './useForecast'

const mockLogout: (() => void)[] = []
jest.mock('expo-secure-store', () => ({
  getItem: jest.fn(() => null),
  setItemAsync: jest.fn(() => Promise.resolve()),
  deleteItemAsync: jest.fn(() => Promise.resolve()),
}))
jest.mock('@/src/api/forecast', () => ({ getForecast: jest.fn() }))
jest.mock('@/src/api/accessMode', () => ({
  accessMode: { subscribeLogout: (fn: () => void) => (mockLogout.push(fn), () => {}) },
}))
jest.mock('./useUser', () => ({ useUser: () => ({ data: { hiddenFeatures: [] } }) }))
jest.mock('./useBudgets', () => ({ useBudgets: () => ({ dataUpdatedAt: 1 }) }))

const forecast = { envelopes: [], nextMonth: null }

function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return renderHook(() => useForecast(), { wrapper })
}

beforeEach(() => jest.mocked(getForecast).mockResolvedValue(forecast as never))

it('is off by default and never fetches', async () => {
  const { result } = render()
  await act(async () => {})
  expect(result.current.data).toBeUndefined()
  expect(getForecast).not.toHaveBeenCalled()
})

it('fetches once turned on, hides again once turned off, and resets on logout', async () => {
  const { result } = render()
  act(() => setForecastOn(true))
  await waitFor(() => expect(result.current.data).toEqual(forecast))
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith('mc-forecast-on', '1')

  act(() => setForecastOn(false))
  expect(result.current.data).toBeUndefined()
  expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('mc-forecast-on')

  act(() => setForecastOn(true))
  await waitFor(() => expect(result.current.data).toEqual(forecast))
  act(() => mockLogout.forEach((fn) => fn()))
  expect(result.current.data).toBeUndefined()
})
