import { createContext, useContext, useEffect, useMemo, useState } from 'react'

const STORAGE_KEY = 'race-assistant-subscriptions-v2'

const AppContext = createContext(null)

function loadSubscriptions() {
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY)
    if (stored) {
      const parsed = JSON.parse(stored)
      if (Array.isArray(parsed)) return parsed
    }
  } catch {
    // sessionStorage 不可用时使用空列表
  }
  return []
}

function defaultReminderLabels(race) {
  if (!race) return ['报名截止', '状态变更', '抽签结果']
  return race.status === 'soon' || race.status === 'full'
    ? ['开放报名', '状态变更', '抽签结果']
    : ['报名截止', '状态变更', '抽签结果']
}

export function AppProvider({ children }) {
  const [subscriptions, setSubscriptions] = useState(loadSubscriptions)

  useEffect(() => {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(subscriptions))
    } catch {
      // 忽略写入失败
    }
  }, [subscriptions])

  const value = useMemo(() => {
    const isSubscribed = (raceId) => subscriptions.some((s) => s.raceId === raceId)

    const addSubscription = (raceId) => {
      setSubscriptions((prev) => {
        if (prev.some((s) => s.raceId === raceId)) return prev
        const now = new Date()
        const subscribedAt = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
        return [
          ...prev,
          {
            raceId,
            subscribedAt,
            reminders: { deadline: true, status: true, draw: false },
            reminderLabels: defaultReminderLabels(),
          },
        ]
      })
    }

    const removeSubscription = (raceId) => {
      setSubscriptions((prev) => prev.filter((s) => s.raceId !== raceId))
    }

    const toggleSubscription = (raceId) => {
      if (isSubscribed(raceId)) removeSubscription(raceId)
      else addSubscription(raceId)
    }

    const toggleReminder = (raceId, key) => {
      setSubscriptions((prev) =>
        prev.map((s) =>
          s.raceId === raceId
            ? { ...s, reminders: { ...s.reminders, [key]: !s.reminders?.[key] } }
            : s,
        ),
      )
    }

    return {
      subscriptions,
      isSubscribed,
      addSubscription,
      removeSubscription,
      toggleSubscription,
      toggleReminder,
    }
  }, [subscriptions])

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用')
  return ctx
}

