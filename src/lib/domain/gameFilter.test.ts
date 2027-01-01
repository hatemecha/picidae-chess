import { describe, expect, it } from 'vitest'
import { countedGames } from './games'
import { createEmptyState } from './mastery'
import { migrateLearnerState } from './migrations'
import { SPEEDS, type GameRecord } from './types'

const game = (id: string, speed?: string, source: GameRecord['source'] = 'lichess'): GameRecord => ({ id, source, white: 'a', black: 'b', result: '1-0', pgn: '', importedAt: 1, ...(speed ? { speed } : {}) })
const settingsFrom = (settings: Record<string, unknown>) => migrateLearnerState({ ...createEmptyState(1), settings }, 1).settings

describe('which games count', () => {
  it('filters by speed but keeps assessment games and games without a known speed', () => {
    const games = [game('1', 'bullet'), game('2', 'blitz'), game('3'), game('4', 'bullet', 'assessment'), game('5', 'ultraBullet')]
    expect(countedGames(games, ['blitz']).map((g) => g.id)).toEqual(['2', '3', '4', '5'])
    expect(countedGames(games, SPEEDS)).toHaveLength(5)
  })
  it('data saved before the setting existed keeps every speed and sixty games', () => {
    expect(settingsFrom({ lang: 'es' })).toMatchObject({ speeds: [...SPEEDS], syncGames: 60 })
    expect(settingsFrom({ speeds: [], syncGames: 5000 })).toMatchObject({ speeds: [...SPEEDS], syncGames: 300 })
    expect(settingsFrom({ speeds: ['rapid', 'x', 'blitz'] }).speeds).toEqual(['blitz', 'rapid'])
  })
})
