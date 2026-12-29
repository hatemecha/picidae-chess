import { expect, type Page } from '@playwright/test'
import { Chess, type Square } from 'chess.js'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

export function baseState() {
  return {
    version: 3,
    createdAt: Date.now(),
    settings: {
      lang: 'es',
      defaultMinutes: 15,
      noPressure: true,
      showCoordinates: true,
      reducedMotion: true,
      engineDepth: 10,
      sound: false
    },
    competencies: {},
    cards: {},
    exerciseStats: {},
    woodpecker: {},
    history: [],
    games: [],
    personalExercises: []
  }
}

export function stateWithActiveItem(item: {
  exerciseId: string
  mode: string
  block: string
  competencyId: string
  estimatedSec?: number
}) {
  const now = Date.now()
  const state = baseState()
  return {
    app: 'picidae',
    exportedAt: new Date(now).toISOString(),
    state: {
      ...state,
      activeSession: {
        plan: {
          id: 'session-fixture-' + now,
          createdAt: now,
          minutes: 15,
          estimatedSec: item.estimatedSec ?? 60,
          blocks: [
            {
              type: item.block,
              competencyId: item.competencyId,
              titleKey: 'block.' + item.block,
              reasonKey: 'reason.' + item.block,
              reasonParams: { competency: item.competencyId },
              estimatedSec: item.estimatedSec ?? 60,
              items: [
                {
                  exerciseId: item.exerciseId,
                  mode: item.mode,
                  block: item.block,
                  estimatedSec: item.estimatedSec ?? 60
                }
              ]
            }
          ],
          rationale: []
        },
        startedAt: now,
        cursor: 0,
        attempts: [],
        itemStartedAt: now,
        completed: false
      }
    }
  }
}

export async function importStateJson(page: Page, data: unknown, expectSpanish = true) {
  const file = join(tmpdir(), 'picidae-test-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.json')
  writeFileSync(file, JSON.stringify(data))
  await page.getByRole('navigation').getByRole('button', { name: expectSpanish ? 'Ajustes' : 'Settings', exact: true }).click()
  const input = page.locator('input[type="file"]')
  await input.setInputFiles(file)
  await expect(page.locator('.banner-ok')).toBeVisible()
}

const ANSWERS: [string, string][] = [
  ['enrocar corto ahora mismo', 'No, hay piezas entre el rey y la torre'],
  ['torre negra de f8 ataca la columna f', 'No, porque f1 está atacada'],
  ['peón de d7 a d5 con dos pasos', 'El peón de e5 captura al paso en d6'],
  ['peón blanco de a7', 'Dama, torre, alfil o caballo'],
  ['caballo blanco desde d4', '8'],
  ['peón blanco de d2', '2'],
  ['torre blanca de e2 ataca la columna e', 'Sí'],
  ['acaban de dar mate con la dama en f7', 'Jaque mate'],
  ['rey negro de h8 no está en jaque', 'Ahogado (sin jugadas legales y sin jaque)'],
  ['rey blanco de e1 está en jaque por la torre negra de e2', 'El rey captura la torre de e2']
]

/** Answers authored prompts from the table and generated drills from chess facts. */
export function expectedAnswer(prompt: string, fen?: string): string {
  const hit = ANSWERS.find(([needle]) => prompt.includes(needle))
  if (hit) return hit[1]
  if (fen) {
    const c = new Chess(fen)
    const mobility = /jugadas legales tiene .* en ([a-h][1-8])\?/.exec(prompt)
    if (mobility) return String(c.moves({ square: mobility[1] as Square }).length)
    if (prompt.includes('¿En qué situación está su rey?')) {
      if (c.isCheckmate()) return 'Jaque mate'
      if (c.inCheck()) return 'Jaque, pero no es mate'
      if (c.isStalemate()) return 'Ahogado (tablas)'
      return 'Ni jaque ni mate'
    }
  }
  throw new Error('No answer mapping for prompt: ' + prompt)
}

export async function answerChoiceCorrect(page: Page) {
  const prompt = (await page.locator('.prompt').first().innerText()).trim()
  const boards = page.locator('[data-fen]')
  const fen = (await boards.count()) > 0 ? ((await boards.first().getAttribute('data-fen')) ?? undefined) : undefined
  const answer = expectedAnswer(prompt, fen)
  await page.getByRole('button', { name: answer, exact: true }).click()
  await page.getByRole('button', { name: 'Comprobar', exact: true }).click()
}

export async function goTrain(page: Page) {
  await page.getByRole('navigation').getByRole('button', { name: 'Entrenar', exact: true }).click()
}

export async function goNav(page: Page, name: string) {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
}
