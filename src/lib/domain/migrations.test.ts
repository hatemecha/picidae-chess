import { describe, expect, it } from 'vitest'
import { CURRENT_VERSION, migrateLearnerState } from './migrations'
import { createEmptyState } from './mastery'

describe('state migrations', () => {
  it('returns a fresh state for missing data', () => {
    const s = migrateLearnerState(undefined, 1000)
    expect(s.version).toBe(CURRENT_VERSION)
    expect(s.competencies).toEqual({})
    expect(s.settings.lang).toBe('es')
    expect(s.settings.theme).toBe('dark')
    expect(s.createdAt).toBe(1000)
  })

  it('keeps a valid theme choice and defaults anything else to dark', () => {
    const base = createEmptyState(1)
    expect(migrateLearnerState({ ...base, settings: { ...base.settings, theme: 'light' } }, 2).settings.theme).toBe('light')
    expect(migrateLearnerState({ ...base, settings: { ...base.settings, theme: 'system' } }, 2).settings.theme).toBe('system')
    expect(migrateLearnerState({ ...base, settings: { ...base.settings, theme: 'neon' } }, 2).settings.theme).toBe('dark')
  })

  it('migrates v1 data and fills missing evidence fields', () => {
    const v1 = {
      version: 1,
      createdAt: 10,
      settings: { lang: 'en', defaultMinutes: 30 },
      competencies: {
        'tactics.fork': {
          id: 'tactics.fork',
          ability: 0.5,
          uncertainty: 0.8,
          attempts: 3,
          successes: 2,
          accuracy: 0.6,
          avgTimeSec: 25,
          items: {
            'ex-1': {
              itemId: 'ex-1',
              seen: 2,
              firstTryNoHelp: 1,
              novelFirstTryNoHelp: 1,
              bestDelayedSuccessDays: 0,
              lastOutcome: 1,
              lastAt: 500,
              lastUsedHint: false,
              lastMode: 'pattern',
              lastBand: 2
            }
          },
          stage: 'practicing'
        }
      },
      cards: {},
      exerciseStats: {},
      history: [],
      games: []
    }
    const s = migrateLearnerState(v1, 1000)
    expect(s.version).toBe(CURRENT_VERSION)
    expect(s.settings.lang).toBe('en')
    expect(s.settings.defaultMinutes).toBe(30)
    // New default settings are filled in.
    expect(s.settings.noPressure).toBe(true)
    expect(s.settings.engineDepth).toBe(12)
    const c = s.competencies['tactics.fork']!
    expect(c.ability).toBe(0.5)
    expect(c.retention).toEqual({ checks: 0, passed: 0 })
    expect(c.gameEvidence).toEqual({ positive: 0, negative: 0 })
    expect(c.items['ex-1']!.noHelpBands).toEqual([])
    expect(c.items['ex-1']!.novelNoHelpBands).toEqual([])
    expect(s.woodpecker).toEqual({})
    expect(s.personalExercises).toEqual([])
  })

  it('keeps v2 data intact and normalizes missing settings', () => {
    const base = createEmptyState(50)
    base.settings.lang = 'en'
    base.competencies['rules.movement'] = {
      id: 'rules.movement',
      ability: -0.2,
      uncertainty: 1.1,
      attempts: 2,
      successes: 1,
      accuracy: 0.5,
      avgTimeSec: 20,
      recentOutcomes: [1, 0],
      retention: { checks: 0, passed: 0 },
      gameEvidence: { positive: 0, negative: 0 },
      items: {},
      stage: 'practicing',
      stageHistory: [{ stage: 'practicing', at: 40, reason: 'ongoing' }]
    }
    const s = migrateLearnerState($stateSnapshot(base), 1000)
    expect(s.version).toBe(CURRENT_VERSION)
    expect(s.competencies['rules.movement']!.ability).toBe(-0.2)
    expect(s.settings.lang).toBe('en')
    expect(s.createdAt).toBe(50)
  })

  it('refuses data from a newer version instead of losing it', () => {
    expect(() => migrateLearnerState({ version: CURRENT_VERSION + 1 }, 0)).toThrow(/newer/)
  })
})

function $stateSnapshot<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
