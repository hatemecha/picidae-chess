#!/usr/bin/env node
// Selects a balanced, deterministic seed set from the Lichess puzzle database (CC0).
// Usage: node scripts/select-puzzles.mjs [--db data/cache/lichess_db_puzzle.csv.zst] [--out data/cache/selected-puzzles.json] [--per-band 20]
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const args = process.argv.slice(2)
function arg(name, fallback) {
  const i = args.indexOf('--' + name)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const dbPath = resolve(arg('db', 'data/cache/lichess_db_puzzle.csv.zst'))
const outPath = resolve(arg('out', 'data/cache/selected-puzzles.json'))
const PER_BAND = Math.max(1, Number(arg('per-band', '20')) || 20)
if (!existsSync(dbPath)) {
  console.error('Missing puzzle database at ' + dbPath + '. Download from https://database.lichess.org/#puzzles')
  process.exit(1)
}

export const RULES = [
  { id: 'mate-basic', competencyId: 'tactics.mate-basic', mode: 'pattern', any: ['mateIn1'], rating: [400, 1600], perBand: PER_BAND },
  { id: 'mate-patterns', competencyId: 'tactics.mate-patterns', mode: 'pattern', any: ['mateIn2', 'mateIn3'], none: ['backRankMate', 'smotheredMate'], rating: [800, 2100], perBand: PER_BAND },
  { id: 'backrank', competencyId: 'tactics.backrank', mode: 'pattern', all: ['backRankMate'], any: ['mateIn1', 'mateIn2', 'mateIn3'], rating: [600, 2200], perBand: PER_BAND },
  { id: 'fork', competencyId: 'tactics.fork', mode: 'pattern', any: ['fork'], none: ['mateIn1', 'mateIn2', 'mateIn3', 'backRankMate'], rating: [500, 2100], perBand: PER_BAND },
  { id: 'pin', competencyId: 'tactics.pin', mode: 'pattern', any: ['pin'], none: ['mateIn1', 'mateIn2', 'mateIn3'], rating: [600, 2300], perBand: PER_BAND },
  { id: 'skewer', competencyId: 'tactics.skewer', mode: 'pattern', any: ['skewer'], none: ['mateIn1', 'mateIn2', 'mateIn3'], rating: [700, 2400], perBand: PER_BAND },
  { id: 'discovered', competencyId: 'tactics.discovered', mode: 'pattern', any: ['discoveredAttack', 'discoveredCheck'], none: ['mateIn1', 'mateIn2', 'mateIn3'], rating: [700, 2300], perBand: PER_BAND },
  { id: 'deflection', competencyId: 'tactics.deflection', mode: 'pattern', any: ['deflection', 'attraction'], none: ['mateIn1', 'mateIn2', 'mateIn3'], rating: [800, 2400], perBand: PER_BAND },
  { id: 'removing-defender', competencyId: 'tactics.removing-defender', mode: 'pattern', any: ['capturingDefender'], none: ['mateIn1', 'mateIn2', 'mateIn3'], rating: [700, 2400], perBand: PER_BAND },
  { id: 'intermediate', competencyId: 'tactics.intermediate', mode: 'pattern', any: ['intermezzo'], none: ['mateIn1', 'mateIn2'], rating: [900, 2400], perBand: PER_BAND },
  { id: 'hanging', competencyId: 'vision.threats', mode: 'pattern', any: ['hangingPiece', 'trappedPiece'], none: ['mateIn1', 'mateIn2', 'mateIn3'], rating: [400, 1700], perBand: PER_BAND },
  { id: 'calculation', competencyId: 'calculation.candidates', mode: 'calculation', any: ['long', 'veryLong'], none: ['mateIn1', 'mateIn2', 'oneMove', 'endgame'], minMoves: 5, rating: [1100, 2400], perBand: PER_BAND },
  { id: 'prophylaxis', competencyId: 'defense.prophylaxis', mode: 'defense', any: ['defensiveMove'], none: ['mateIn1', 'mateIn2'], minMoves: 3, rating: [600, 2100], perBand: PER_BAND },
  { id: 'defend', competencyId: 'defense.defend', mode: 'defense', any: ['equality'], none: ['mateIn1', 'mateIn2'], rating: [700, 2600], perBand: PER_BAND, minPlays: 250, minPopularity: 85, maxRd: 100 },
  { id: 'endgame-basics', competencyId: 'endgame.basics', mode: 'pattern', any: ['endgame'], none: ['mateIn1', 'mateIn2', 'mateIn3'], rating: [600, 1900], perBand: PER_BAND },
  { id: 'endgame-technique', competencyId: 'endgame.technique', mode: 'conversion', any: ['endgame'], allAny: [['advantage', 'crushing', 'promotion']], none: ['mateIn1', 'mateIn2'], rating: [900, 2300], perBand: PER_BAND },
  { id: 'endgame-defense', competencyId: 'endgame.defense', mode: 'defense', any: ['endgame'], allAny: [['defensiveMove', 'equality']], rating: [800, 2300], perBand: PER_BAND }
]

const BAND_NAMES = ['', 'b1', 'b2', 'b3', 'b4', 'b5']
function band(rating) {
  if (rating < 1000) return 1
  if (rating < 1300) return 2
  if (rating < 1700) return 3
  if (rating < 2100) return 4
  return 5
}
function fnv(s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}
function matches(rule, row) {
  const th = row.themes
  if (rule.any && !rule.any.some((t) => th.has(t))) return false
  if (rule.all && !rule.all.every((t) => th.has(t))) return false
  if (rule.allAny && !rule.allAny.every((group) => group.some((t) => th.has(t)))) return false
  if (rule.none && rule.none.some((t) => th.has(t))) return false
  if (row.rating < rule.rating[0] || row.rating > rule.rating[1]) return false
  if (rule.minMoves && row.moves.length < rule.minMoves) return false
  return true
}

const buckets = new Map()
const MAX_PER_BUCKET = PER_BAND * 3
function offer(rule, row) {
  const b = band(row.rating)
  const key = rule.id + ':' + b
  let arr = buckets.get(key)
  if (!arr) {
    arr = []
    buckets.set(key, arr)
  }
  arr.push({ row, priority: fnv(row.puzzleId + rule.id) })
  if (arr.length > MAX_PER_BUCKET * 3) {
    arr.sort((a, b) => a.priority - b.priority)
    arr.length = MAX_PER_BUCKET
  }
}

const child = spawn('zstdcat', [dbPath], { stdio: ['ignore', 'pipe', 'inherit'] })
const rl = createInterface({ input: child.stdout })
let headerSkipped = false
let scanned = 0
for await (const line of rl) {
  if (!headerSkipped) {
    headerSkipped = true
    continue
  }
  scanned++
  const parts = line.split(',')
  if (parts.length < 9) continue
  const popularity = Number(parts[5])
  const plays = Number(parts[6])
  const rd = Number(parts[4])
  const rating = Number(parts[3])
  const row = {
    puzzleId: parts[0],
    fen: parts[1],
    moves: parts[2].split(' ').filter(Boolean),
    rating,
    rd,
    popularity,
    plays,
    themes: new Set(parts[7].split(' ').filter(Boolean)),
    themeList: parts[7].split(' ').filter(Boolean),
    gameUrl: parts[8],
    openingTags: parts[9] || ''
  }
  for (const rule of RULES) {
    if (popularity < (rule.minPopularity ?? 90) || plays < (rule.minPlays ?? 800) || rd > (rule.maxRd ?? 90)) continue
    if (matches(rule, row)) offer(rule, row)
  }
}
await new Promise((res) => child.on('close', res))

const usedIds = new Set()
const usedFens = new Set()
const selected = []
for (const rule of RULES) {
  const chosen = []
  for (let b = 1; b <= 5; b++) {
    const arr = (buckets.get(rule.id + ':' + b) || []).slice().sort((a, b2) => a.priority - b2.priority)
    let taken = 0
    for (const item of arr) {
      if (taken >= rule.perBand) break
      const key = item.row.puzzleId
      if (usedIds.has(key) || usedFens.has(item.row.fen)) continue
      usedIds.add(key)
      usedFens.add(item.row.fen)
      chosen.push(item.row)
      taken++
    }
  }
  for (const item of chosen) {
    selected.push({
      puzzleId: item.puzzleId,
      fen: item.fen,
      moves: item.moves,
      rating: item.rating,
      themes: item.themeList,
      gameUrl: item.gameUrl,
      openingTags: item.openingTags,
      ruleId: rule.id,
      competencyId: rule.competencyId,
      mode: rule.mode
    })
  }
  console.log(rule.id.padEnd(20), chosen.length)
}
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, JSON.stringify({ source: 'Lichess puzzle database', license: 'CC0-1.0', url: 'https://database.lichess.org/#puzzles', scanned, selected }, null, 1))
console.log('Scanned', scanned, 'puzzles; selected', selected.length, '->', outPath)
