import { fireEvent, waitFor } from '@testing-library/react-native'
import { renderWithProviders } from '@/src/test-utils/renderWithProviders'
import SetupScreen from './setup'
import { updateBudget } from '@/src/api/budgets'
import { addCategory, getSplitBuckets } from '@/src/api/categories'
import { addGroup, updateGroup } from '@/src/api/groups'
import { track } from '@/src/lib/analytics'
import { INCOME_CATEGORY } from '@/src/lib/envelope'
import { slide } from '@/src/test-utils/slide'

// The usual setup steps, as on a binary without the file picker; setup.import.test.tsx covers the import.
import { addRecurringIncome } from '@/src/api/incomes'
import { toLocalDateString } from '@/src/lib/date'
import { paydayHint, paydayInMonth } from '@/src/lib/upcomingPay'

jest.mock('@/src/api/incomes', () => ({ addRecurringIncome: jest.fn(async () => undefined) }))
jest.mock('@/src/lib/filePicker', () => ({ canPickFiles: false, pickFile: jest.fn() }))

jest.mock('@/src/lib/analytics', () => ({ track: jest.fn(), startTimer: () => () => 7 }))
jest.mock('@/src/api/account', () => ({
  getUser: jest.fn(async () => ({ onboardedAt: null })),
  updateUser: jest.fn(async (patch) => patch),
}))
jest.mock('@/src/api/billing', () => ({
  completeOnboarding: jest.fn(async () => ({ onboardedAt: '2026-10-08T12:00:00.000Z', access: {} })),
}))
jest.mock('@/src/api/budgets', () => ({
  getBudgets: jest.fn(async () => []),
  updateBudget: jest.fn(async () => ({})),
}))
jest.mock('@/src/api/groups', () => ({ addGroup: jest.fn(async () => ({})), updateGroup: jest.fn(async () => ({})) }))
jest.mock('@/src/api/categories', () => ({
  addCategory: jest.fn(async () => ({})),
  getSplitBuckets: jest.fn(async () => ({})),
}))
jest.mock('@/src/api/accessMode', () => ({ accessMode: { subscribeLogout: () => () => {} } }))
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => {}), deleteItemAsync: jest.fn(async () => {}) }))

beforeEach(() => jest.clearAllMocks())

const PICK_OWN = 'Build my own budget'
// What each envelope was assigned, keyed by its category label.
const assigned = (): Record<string, number> =>
  Object.fromEntries(
    (updateBudget as jest.Mock).mock.calls.map(([, category, body]) => [category, Number(body.assigned)]),
  )
const completed = () =>
  (track as jest.Mock).mock.calls.filter(([e]) => e === 'onboarding_completed').map(([, p]) => p)

it('finishes from the income step on the starter budget, income split the suggested way', async () => {
  const { getByText, queryByText, getByLabelText, unmount } = renderWithProviders(<SetupScreen />)
  fireEvent.press(getByText('Continue')) // currency
  fireEvent.press(getByText('₹50,000'))
  slide(getByLabelText('Slide to finish setup'))
  await waitFor(() => expect(completed()).toHaveLength(1), { timeout: 3000 })

  // Plain names; icons travel separately.
  expect((addGroup as jest.Mock).mock.calls.map(([name]) => name)).toEqual(['Essentials', 'Lifestyle'])
  // Default groups' icons follow their names, so there's nothing to update.
  expect(updateGroup).not.toHaveBeenCalled()
  expect(addCategory).toHaveBeenCalledTimes(5)
  expect(addCategory).toHaveBeenCalledWith('Rent', 'Essentials', 'House')
  expect(addCategory).toHaveBeenCalledWith('Eating out', 'Lifestyle', 'ForkKnife')
  // Defaults are known categories, so there's nothing to ask Jev.
  expect(getSplitBuckets).not.toHaveBeenCalled()
  const rows = assigned()
  expect(rows[INCOME_CATEGORY]).toBe(50000)
  // The same starter budget Web makes from 50,000 (its app/onboarding/split.test.tsx).
  expect(rows).toEqual({
    [INCOME_CATEGORY]: 50000,
    Rent: 18100,
    Groceries: 8900,
    Utilities: 4400,
    'Eating out': 9300,
    Entertainment: 9300,
  })
  expect(completed()).toEqual([
    { total_seconds: 7, groups_count: 2, categories_count: 5, currency: 'INR', customized: false, skipped_income: false },
  ])
  // Never reached the groups step.
  expect(queryByText('Group your money')).toBeNull()
  unmount()
})

// The server once refused this call until the trial started, which locked people who picked an icon out of the app.
it('still finishes when a picked group icon fails to save', async () => {
  ;(updateGroup as jest.Mock).mockRejectedValueOnce(new Error('Failed to update group'))
  const { getByText, getByLabelText, unmount } = renderWithProviders(<SetupScreen />)
  fireEvent.press(getByText('Continue')) // currency
  fireEvent.press(getByText(PICK_OWN))
  fireEvent.press(getByLabelText('Icon: Basket. Change icon'))
  fireEvent.changeText(getByLabelText('Search icons'), 'dog')
  fireEvent.press(getByLabelText('Dog'))
  fireEvent.press(getByText('Continue')) // groups
  slide(getByLabelText('Slide to finish setup')) // categories
  await waitFor(() => expect(completed()).toHaveLength(1), { timeout: 3000 })
  expect(updateGroup).toHaveBeenCalledWith(expect.any(String), { icon: 'Dog' })
  unmount()
})

it('asks which day pay lands, and sets the schedule up first from it', async () => {
  const today = toLocalDateString()
  const { getByText, queryByLabelText, getByLabelText, unmount } = renderWithProviders(<SetupScreen />)
  fireEvent.press(getByText('Continue')) // currency
  expect(queryByLabelText(/Change payday/)).toBeNull()
  fireEvent.press(getByText('₹50,000'))
  expect(getByText(paydayHint(Number(today.slice(8, 10)), today))).toBeTruthy()
  fireEvent.press(getByLabelText(/Change payday/))
  fireEvent.press(getByLabelText('The 31st'))
  expect(getByLabelText('Lands on the 31st. Change payday')).toBeTruthy()
  expect(getByText(paydayHint(31, today))).toBeTruthy()
  slide(getByLabelText('Slide to finish setup'))
  await waitFor(() => expect(completed()).toHaveLength(1), { timeout: 3000 })
  expect(addRecurringIncome).toHaveBeenCalledWith({
    label: 'Monthly income', amount: '50000', frequency: 'monthly', start_date: paydayInMonth(31, today), anchor_day: 31, client_id: 'onboarding-income',
  })
  expect((addRecurringIncome as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan((updateBudget as jest.Mock).mock.invocationCallOrder[0])
  unmount()
})

it('skips income and still sets up the starter envelopes, all at zero', async () => {
  const { getByText, findByText, unmount } = renderWithProviders(<SetupScreen />)
  fireEvent.press(getByText('Continue')) // currency
  expect(getByText('You can add it from Home any time')).toBeTruthy()
  fireEvent.press(getByText('Skip for now'))
  expect(await findByText('Not set yet', {}, { timeout: 3000 })).toBeTruthy()

  const rows = assigned()
  expect(Object.keys(rows)).toHaveLength(6)
  expect(Object.values(rows).every((v) => v === 0)).toBe(true)
  expect(completed()[0]).toMatchObject({ customized: false, skipped_income: true })
  unmount()
})

it('picks its own categories without income, finishing at the categories step', async () => {
  const { getByText, queryByText, getByLabelText, unmount } = renderWithProviders(<SetupScreen />)
  fireEvent.press(getByText('Continue')) // currency
  fireEvent.press(getByText(PICK_OWN))
  fireEvent.press(getByText('Continue')) // groups
  slide(getByLabelText('Slide to finish setup')) // categories
  await waitFor(() => expect(completed()).toHaveLength(1), { timeout: 3000 })
  expect(queryByText('Assign your money')).toBeNull()
  expect(completed()[0]).toMatchObject({ customized: true, skipped_income: true })
  unmount()
})

it('lets the assign step finish with money left over', async () => {
  const { getByText, findByText, getAllByText, getByLabelText, unmount } = renderWithProviders(<SetupScreen />)
  fireEvent.press(getByText('Continue')) // currency
  fireEvent.press(getByText('₹50,000'))
  fireEvent.press(getByText(PICK_OWN))
  fireEvent.press(getByText('Continue')) // groups
  fireEvent.press(getByText('Continue')) // categories
  await findByText('Here’s your plan')
  fireEvent.press(getByText('Rent'))
  fireEvent.press(getAllByText('1').at(-1)!)
  fireEvent.press(getByText('Done'))
  expect(getByText(/left\. You can plan it later$/)).toBeTruthy()
  slide(getByLabelText('Slide to finish setup'))
  await waitFor(() => expect(completed()).toHaveLength(1), { timeout: 3000 })
  expect(assigned()['Rent']).toBe(1)
  unmount()
})

// Edits made on the custom path stay, so going back can't finish them
// through the starter path and report them as not customized.
it('stays on the custom path after going back from the groups step', () => {
  const { getByText, queryByText, getByLabelText, unmount } = renderWithProviders(<SetupScreen />)
  fireEvent.press(getByText('Continue')) // currency
  fireEvent.press(getByText('₹50,000'))
  fireEvent.press(getByText(PICK_OWN))
  expect(getByText('Group your money')).toBeTruthy()
  fireEvent.press(getByLabelText('Go back'))
  expect(queryByText(PICK_OWN)).toBeNull()
  fireEvent.press(getByText('Continue'))
  expect(getByText('Group your money')).toBeTruthy()
  unmount()
})
