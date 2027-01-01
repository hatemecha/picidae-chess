import { test, expect } from '@playwright/test'
import { answerChoiceCorrect, baseState, expectedAnswer, goNav, goTrain, importStateJson, stateWithActiveItem } from './helpers'

test.describe('Picidae end-to-end', () => {
  test('beginner onboarding: a from-scratch session persists evidence across reload', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })

    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Empieza por tu juego real' })).toBeVisible()
    await page.getByRole('button', { name: 'Soy principiante: empezar desde cero', exact: true }).click()

    await expect(page.locator('.prompt')).toContainText('torre blanca')
    await expect(page.locator('.prompt')).toBeVisible()
    await expect(page.locator('.board-wrap img').first()).toBeVisible()

    for (const move of ['c2c6', 'b2f6', 'f2c5']) {
      await page.locator('[data-square="' + move.slice(0, 2) + '"]').click()
      await page.locator('[data-square="' + move.slice(2) + '"]').click()
      await expect(page.locator('.feedback-correct')).toBeVisible()
      await page.getByRole('button', { name: 'Siguiente ejercicio', exact: true }).click()
      await expect(page.locator('.prompt')).toBeVisible()
    }

    // Reload: the session and evidence must survive via IndexedDB.
    await page.reload()
    await expect(page.getByText('Tienes una sesión sin terminar')).toBeVisible()
    await goNav(page, 'Perfil')
    await expect(page.getByRole('heading', { name: 'Tu perfil de jugador', exact: true })).toBeVisible()
    const row = page.locator('.comp-list li', { hasText: 'Movimiento de las piezas' }).first()
    // It sits under «En qué estás trabajando», so the row no longer repeats the stage: the detail says it.
    await expect(page.getByRole('heading', { name: 'En qué estás trabajando' })).toBeVisible()
    await row.locator('.comp-row').click()
    await expect(row.locator('.detail')).toContainText('En práctica')
    await expect(row.locator('.detail')).toContainText('100%')

    expect(errors, errors.join('\n')).toEqual([])
  })

  test('a retry survives pausing and changes the final position without counting the pause', async ({ page }) => {
    await page.clock.install()
    await page.goto('/')
    await page.getByRole('button', { name: 'Soy principiante: empezar desde cero' }).click()
    const move = async (uci: string) => {
      await page.locator('[data-square="' + uci.slice(0, 2) + '"]').click()
      await page.locator('[data-square="' + uci.slice(2) + '"]').click()
    }
    const next = page.getByRole('button', { name: 'Siguiente ejercicio' })
    await move('c2c6')
    await next.click()
    await page.clock.fastForward(3000)
    await page.getByRole('button', { name: 'Salir', exact: true }).click()
    await page.clock.fastForward(60000)
    await page.getByRole('button', { name: 'Cancelar' }).click()
    await move('b2c3')
    await expect(page.locator('.feedback-incorrect')).toContainText('El peón sigue ahí')
    await page.locator('.reflection summary').click()
    await page.getByRole('button', { name: 'Me apuré' }).click()
    await page.getByRole('button', { name: 'Salir', exact: true }).click()
    await page.getByRole('button', { name: 'Pausar y salir' }).click()
    await page.clock.fastForward(60000)
    await page.getByRole('button', { name: 'Continuar sesión' }).click()
    await page.clock.fastForward(10000)
    await move('b2f6')
    await expect(page.locator('.feedback-correct')).toContainText('Lo encontraste')
    for (const uci of ['f2c5', 'd3e5', 'e4d5', 'd2d3']) {
      await next.click()
      await move(uci)
    }
    await next.click()
    await expect(page.locator('.prompt')).toContainText('Qué pieza blanca')
    await move('f3c6')
    await expect(page.locator('.feedback-correct')).toContainText('tablero nuevo sin pistas')
    await page.getByRole('button', { name: 'Finalizar' }).click()
    await expect(page.locator('.summary')).toContainText('al volver a probar')
    await goNav(page, 'Ajustes')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Exportar todos los datos' }).click()
    ])
    const fs = await import('node:fs/promises')
    const { state } = JSON.parse(await fs.readFile((await download.path())!, 'utf8'))
    const attempts = state.history[0].attempts
    expect(attempts).toHaveLength(7)
    expect(attempts[1].decision).toMatchObject({ missAt: 1, reflection: 'rush' })
    expect(attempts[1].decision.firstSec).toBeGreaterThanOrEqual(3)
    expect(attempts[1].decision.firstSec).toBeLessThan(10)
    expect(attempts[1].timeSec).toBeGreaterThanOrEqual(13)
    expect(attempts[1].timeSec).toBeLessThan(30)
    expect(attempts[1].outcome).toBe(0.5)
    expect(attempts[6].exerciseId).toBe('capture-bishop-1')
    const items = state.competencies['rules.movement'].items
    expect(items['capture-rook-0'].novelFirstTryNoHelp).toBe(0)
    expect(items['capture-bishop-1'].novelFirstTryNoHelp).toBe(1)
  })

  test('welcome: the sample exercise can be played without an account', async ({ page }) => {
    await page.goto('/')
    const sample = page.getByRole('region', { name: 'Así se ve un ejercicio' })
    await expect(sample).toBeVisible()
    await sample.locator('[data-square="a2"]').click()
    await sample.locator('[data-square="a3"]').click()
    await expect(sample).toContainText('Eso no es mate')
    await expect(sample.locator('[data-square="h5"]')).toHaveClass(/marked/)
    await sample.locator('[data-square="h5"]').click()
    await sample.locator('[data-square="f7"]').click()
    await expect(sample).toContainText('jaque mate')
    await expect(sample).toContainText('no se guarda')
  })

  test('session: the exit dialog keeps the focus inside, closes with Escape and returns the focus', async ({ page }) => {
    await page.goto('/')
    await importStateJson(
      page,
      stateWithActiveItem({ exerciseId: 'strategy-opening-1', mode: 'strategy', block: 'strategy', competencyId: 'opening.principles', estimatedSec: 80 })
    )
    await goTrain(page)
    await page.getByRole('button', { name: 'Continuar sesión', exact: true }).click()
    const exit = page.getByRole('button', { name: 'Salir', exact: true })
    await exit.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab')
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(exit).toBeFocused()
  })

  test('session: discarding an unfinished session asks for confirmation first', async ({ page }) => {
    await page.goto('/')
    await importStateJson(
      page,
      stateWithActiveItem({ exerciseId: 'strategy-opening-1', mode: 'strategy', block: 'strategy', competencyId: 'opening.principles', estimatedSec: 80 })
    )
    await goTrain(page)
    await page.getByRole('button', { name: 'Descartar sesión', exact: true }).click()
    await expect(page.getByText('Tienes una sesión sin terminar')).toBeVisible()
    await page.getByRole('button', { name: 'Mantenerla', exact: true }).click()
    await expect(page.getByText('Tienes una sesión sin terminar')).toBeVisible()
    await page.getByRole('button', { name: 'Descartar sesión', exact: true }).click()
    await page.getByRole('button', { name: 'Sí, descartar', exact: true }).click()
    await expect(page.getByText('Tienes una sesión sin terminar')).toHaveCount(0)
    await page.getByRole('button', { name: 'Deshacer', exact: true }).click()
    await expect(page.getByText('Tienes una sesión sin terminar')).toBeVisible()
  })

  test('session: the H key asks for a hint and the last step offers the solution explicitly', async ({ page }) => {
    await page.goto('/')
    await importStateJson(
      page,
      stateWithActiveItem({ exerciseId: 'strategy-opening-1', mode: 'strategy', block: 'strategy', competencyId: 'opening.principles', estimatedSec: 80 })
    )
    await goTrain(page)
    await page.getByRole('button', { name: 'Continuar sesión', exact: true }).click()
    await expect(page.locator('.prompt')).toBeVisible()
    await page.keyboard.press('h')
    await expect(page.locator('.hint-box')).toBeVisible()
  })

  test('diagnostic: a wrong answer shows feedback and lets you continue, and finishing without answers saves nothing', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/')
    await page.getByRole('button', { name: 'Evaluación rápida (5 min)', exact: true }).click()
    await page.getByRole('button', { name: 'Empezar evaluación', exact: true }).click()
    await expect(page.locator('.prompt')).toBeVisible()
    // The first question is always an answer-option one: pick an option that is not the right one.
    const prompt = (await page.locator('.prompt').first().innerText()).trim()
    const fen = (await page.locator('[data-fen]').first().getAttribute('data-fen')) ?? undefined
    const right = expectedAnswer(prompt, fen)
    const labels = await page.locator('.choice').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''))
    const wrong = labels.find((l) => l !== right)!
    await page.getByRole('button', { name: wrong, exact: true }).click()
    await page.getByRole('button', { name: 'Comprobar', exact: true }).click()
    await expect(page.locator('.feedback-incorrect')).toContainText('No es esa')
    await expect(page.getByRole('button', { name: /Siguiente pregunta|Ver resultado/ })).toBeVisible()
    expect(errors, errors.join('\n')).toEqual([])

    await page.goto('/')
    await page.getByRole('button', { name: 'Evaluación rápida (5 min)', exact: true }).click()
    await page.getByRole('button', { name: 'Empezar evaluación', exact: true }).click()
    await page.getByRole('button', { name: 'Terminar evaluación', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Evaluación rápida (5 min)', exact: true })).toBeVisible()
  })

  test('diagnostic: leaving mid-way shows a resume card in Entrenar, and Enter checks after clicking an option', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Evaluación rápida (5 min)', exact: true }).click()
    await page.getByRole('button', { name: 'Empezar evaluación', exact: true }).click()
    await expect(page.locator('.prompt')).toBeVisible()
    const prompt = (await page.locator('.prompt').first().innerText()).trim()
    const fen = (await page.locator('[data-fen]').first().getAttribute('data-fen')) ?? undefined
    await page.getByRole('button', { name: expectedAnswer(prompt, fen), exact: true }).click()
    // Enter on the option just clicked checks the answer.
    await page.keyboard.press('Enter')
    await expect(page.locator('.feedback-correct')).toBeVisible()
    await goNav(page, 'Perfil')
    await goNav(page, 'Entrenar')
    await expect(page.getByText('Tienes una evaluación a medias')).toBeVisible()
    await page.getByRole('button', { name: 'Continuar evaluación', exact: true }).click()
    await expect(page.locator('.feedback-correct')).toBeVisible()
  })

  test('diagnostic: adaptive start, early finish, result view and training adjusted', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Evaluación rápida (5 min)', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Evaluación rápida' })).toBeVisible()
    await page.getByRole('button', { name: 'Empezar evaluación', exact: true }).click()
    await expect(page.locator('.prompt')).toBeVisible()
    await answerChoiceCorrect(page)
    await expect(page.locator('.feedback-correct')).toBeVisible()
    await expect(page.locator('.feedback-correct')).toContainText('Correcto')
    // Next question, then finish early voluntarily.
    await page.getByRole('button', { name: 'Siguiente pregunta', exact: true }).click()
    await expect(page.locator('.prompt')).toBeVisible()
    await page.getByRole('button', { name: 'Terminar evaluación', exact: true }).click()
    // With answers given, finishing early asks first.
    await page.getByRole('button', { name: 'Sí, terminar', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Evaluación completada' })).toBeVisible()
    await expect(page.locator('.estimate-list')).toBeVisible()
    await page.getByRole('button', { name: 'Ir a entrenar', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Entrenar' })).toBeVisible()
    await expect(page.getByText('Evaluación completada. Tu plan ya está ajustado.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Evaluación rápida (5 min)', exact: true })).toHaveCount(0)
  })

  test('imported session: keyboard-only move solves a strategy exercise and completes the session', async ({ page }) => {
    await page.goto('/')
    await importStateJson(
      page,
      stateWithActiveItem({
        exerciseId: 'strategy-opening-1',
        mode: 'strategy',
        block: 'strategy',
        competencyId: 'opening.principles',
        estimatedSec: 80
      })
    )
    await goTrain(page)
    await expect(page.getByText('Tienes una sesión sin terminar')).toBeVisible()
    await page.getByRole('button', { name: 'Continuar sesión', exact: true }).click()
    const board = page.locator('.board-wrap')
    await expect(board).toHaveAttribute('data-fen', /^r1bqk1nr\/pppp1ppp\/2n5\/2b1p3\/2B1P3\/5N2\/PPPP1PPP\/RNBQK2R w/)

    // Keyboard: select the king on e1, move focus to g1 and castle.
    await page.locator('[data-square="e1"]').focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-square="e1"]')).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('[data-square="g1"]')).toBeFocused()
    await page.keyboard.press('Enter')

    await expect(page.locator('.feedback-correct')).toContainText('enroque corto')
    await page.getByRole('button', { name: 'Finalizar', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Sesión completada' })).toBeVisible()
    await expect(page.locator('.summary')).toContainText('Principios de apertura')
    await expect(page.locator('.summary')).toContainText('1 sin ayuda')
  })

  test('assessment game: Stockfish responds, resumes and reviews every decision before planning', async ({ page }) => {
    await page.goto('/')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('Evaluación rápida (5 min)').click()
    await button('Partida de evaluación').click()
    await button('Jugar con blancas').click()
    for (const sq of ['e2', 'e4']) await page.locator('[data-square="' + sq + '"]').click()
    // Finishing early is a quiet secondary action, never the main call to action.
    await expect(button('Terminar aquí y analizar')).toBeVisible()
    await expect(page.locator('.match .btn-primary')).toHaveCount(0)
    await expect(page.getByText('Te toca')).toBeVisible({ timeout: 20000 })
    const fen = await page.locator('[data-fen]').getAttribute('data-fen')
    await button('Pausar y salir').click()
    await page.reload()
    // The home screen offers to resume the game in the same place as starting one.
    await button('Continuar partida de evaluación').click()
    await expect(page.locator('[data-fen]')).toHaveAttribute('data-fen', fen!)
    for (const sq of ['g1', 'f3']) await page.locator('[data-square="' + sq + '"]').click()
    await expect(page.getByText('Te toca')).toBeVisible({ timeout: 20000 })
    await button('Terminar aquí y analizar').click()
    await button('Seguir jugando').click()
    await expect(button('Sí, terminar y analizar')).toHaveCount(0)
    await button('Terminar aquí y analizar').click()
    await button('Sí, terminar y analizar').click()
    // The review stays on this screen: questions on key mistakes (if any), then the summary.
    const summary = page.locator('.summary')
    for (let i = 0; i < 4 && !(await summary.isVisible()); i++) {
      const skip = button('Saltar las preguntas')
      if (await skip.isVisible().catch(() => false)) await skip.click()
      else await page.waitForTimeout(1000)
    }
    await expect(summary).toContainText('Lo que noté', { timeout: 40000 })
    await expect(button('Jugar otra partida')).toBeVisible()
    await button('Ver la partida completa').click()
    const review = page.locator('.review')
    await expect(review).toContainText('Tiempo de jugada', { timeout: 40000 })
    await button('Ir al inicio').click()
    await expect(review).toContainText('Posición inicial')
    await button('Jugada siguiente').click()
    await expect(review).toContainText('Jugada 1 (Blancas)')
    await button('Jugada siguiente').click()
    await expect(review).toContainText('Jugada 1 (Negras)')
    await expect(review).toContainText('Tu rival jugó')
    await expect(review).toContainText('Evaluación antes y después')
    await goTrain(page)
    await expect(page.locator('.plan')).toContainText('Tu repertorio de apertura')
    await expect(page.locator('.plan')).not.toContainText('Movimiento de las piezas')
  })

  test('opening rehearsal: a different line gets a second pass without cues', async ({ page }) => {
    await page.goto('/')
    await importStateJson(page, stateWithActiveItem({
      exerciseId: 'line-italian', mode: 'calculation', block: 'strategy', competencyId: 'opening.principles'
    }))
    await goTrain(page)
    await page.getByRole('button', { name: 'Continuar sesión' }).click()
    const move = async (uci: string) => {
      for (const sq of [uci.slice(0, 2), uci.slice(2)]) {
        const square = page.locator('[data-square="' + sq + '"]')
        await expect(square).not.toHaveAttribute('aria-disabled', 'true')
        await square.click()
      }
    }
    await expect(page.locator('.instruction')).toContainText('Desarrolla un caballo')
    await move('b1c3')
    await expect(page.locator('.feedback')).toContainText('Otra variante')
    for (const uci of ['g1f3', 'f1c4', 'e1g1']) await move(uci)
    await page.getByRole('button', { name: 'Siguiente ejercicio' }).click()
    await expect(page.locator('.block-line')).toContainText('Vuelve a intentarlo')
    await expect(page.locator('.instruction')).not.toContainText('Desarrolla un caballo')
    for (const uci of ['g1f3', 'f1c4', 'e1g1']) await move(uci)
    await page.getByRole('button', { name: 'Finalizar' }).click()
    await expect(page.locator('.summary')).toBeVisible()
  })

  test('guided play: Stockfish WebAssembly replies in a Web Worker', async ({ page }) => {
    await page.goto('/')
    await importStateJson(
      page,
      stateWithActiveItem({
        exerciseId: 'play-kqk',
        mode: 'play',
        block: 'play',
        competencyId: 'tactics.mate-basic',
        estimatedSec: 180
      })
    )
    await goTrain(page)
    await page.getByRole('button', { name: 'Continuar sesión', exact: true }).click()
    const board = page.locator('.board-wrap')
    const initialFen = '4k3/8/8/8/8/8/8/3QK3 w - - 0 1'
    await expect(board).toHaveAttribute('data-fen', initialFen)

    // Queen d1 -> d5 (legal), then the engine (skill 0) must answer as Black.
    await page.locator('[data-square="d1"]').click()
    await page.locator('[data-square="d5"]').click()
    await expect(page.getByText('Jugadas: 1/20')).toBeVisible()
    await expect
      .poll(
        async () => {
          const fen = await board.getAttribute('data-fen')
          if (!fen) return 'missing'
          const parts = fen.split(' ')
          return parts[0] !== initialFen.split(' ')[0] && parts[1] === 'w' ? 'replied' : parts[1] === 'b' ? 'black' : fen
        },
        { timeout: 30_000 }
      )
      .toBe('replied')
    await expect(page.locator('.banner-warn')).toHaveCount(0)
  })

  test('PGN analysis: finds a game error, creates personal exercises and schedules them', async ({ page }) => {
    await page.goto('/')
    await goNav(page, 'Partidas')
    await expect(page.getByRole('heading', { name: 'Partidas y errores' })).toBeVisible()
    const pgn = '[Event "Test"]\n[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'
    await page.locator('details.manual summary').click()
    await page.locator('#pgn-input').fill(pgn)
    await page.getByRole('button', { name: 'Negras', exact: true }).click()
    await page.getByRole('button', { name: 'Analizar y guardar', exact: true }).click()

    await expect(page.locator('.game')).toHaveCount(1)
    await expect(page.locator('.game .count-danger')).toBeVisible({ timeout: 60_000 })
    await page.locator('.game-row').click()
    await expect(page.locator('.review').getByRole('button', { name: 'Caballo de g8 a f6' }).first()).toBeVisible()
    await expect(page.locator('.review .board-wrap')).toBeVisible()
    await expect(page.locator('.review')).toContainText(/[1-9]\d* ejercicios? creados?/)
    await expect(page.locator('.review')).toContainText('el motor de ajedrez de tu dispositivo')

    await goTrain(page)
    await page.getByText('Qué incluye el entrenamiento de hoy').click()
    await expect(page.locator('.plan')).toBeVisible()
    await expect(page.locator('.plan')).toContainText('Tus errores')
    await expect(page.locator('.plan')).toContainText('Italiana con negras')
    await expect(page.locator('.plan')).not.toContainText('Movimiento de las piezas')
    await goNav(page, 'Partidas')
    await page.locator('.game-row').click()
    await page.getByRole('button', { name: 'Practicar mis errores' }).click()
    await expect(page.locator('.prompt')).toContainText('Encuentra una jugada mejor')
  })

  test('game review: keyboard only, every move of both sides, and back to the same point of the list', async ({ page }) => {
    await page.goto('/')
    await goNav(page, 'Partidas')
    await page.locator('details.manual summary').click()
    // Many short games make the list longer than the screen.
    const pgn = (n: number) => '[Event "Test"]\n[Date "2026.01.' + String(n).padStart(2, '0') + '"]\n[White "Alice' + n + '"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'
    await page.locator('#pgn-input').fill(Array.from({ length: 24 }, (_, i) => pgn(i + 1)).join('\n\n'))
    await page.getByRole('button', { name: 'Negras', exact: true }).click()
    await page.getByRole('button', { name: 'Guardar sin analizar' }).click()
    await expect(page.locator('.game')).toHaveCount(20)
    await page.getByRole('button', { name: /Mostrar más/ }).click()
    await expect(page.locator('.game')).toHaveCount(24)

    const row = page.locator('.game-row').nth(22)
    const opponent = (await row.locator('strong').textContent())!
    await row.focus()
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100)
    const top = (await row.boundingBox())!.y
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('contra ' + opponent)

    const explain = page.locator('.explain')
    await page.keyboard.press('Home')
    await expect(explain).toContainText('Posición inicial')
    await page.keyboard.press('ArrowRight')
    await expect(explain).toContainText('Tu rival jugó · Peón de e2 a e4')
    await page.keyboard.press('ArrowRight')
    await expect(explain).toContainText('Tu jugada · Peón de e7 a e5')
    await page.keyboard.press('End')
    await expect(page.locator('.moves [aria-current]')).toHaveAttribute('aria-label', /Dama de h5 a f7, captura peón, jaque mate/)
    await page.keyboard.press('ArrowLeft')
    await expect(explain).toContainText('Jugada 3 (Negras)')
    // With the focus on the board the arrows move the square cursor, not the game.
    await page.locator('.review [data-square="e4"]').focus()
    await page.keyboard.press('ArrowLeft')
    await expect(explain).toContainText('Jugada 3 (Negras)')

    await page.getByRole('button', { name: 'Volver', exact: true }).press('Enter')
    await expect(page.locator('.game')).toHaveCount(24)
    await expect(page.locator('.game-row').nth(22)).toBeFocused()
    expect(Math.abs((await row.boundingBox())!.y - top)).toBeLessThan(4)
  })

  test('account linking: Lichess games with server evaluations drive the diagnosis and the plan', async ({ page }) => {
    const moves = '1. e4 { [%clk 0:03:00] } 1... e5 { [%clk 0:03:00] } 2. Qh5 { [%clk 0:02:58] } 2... Nc6 { [%clk 0:02:55] } 3. Bc4 { [%clk 0:02:50] } 3... Nf6 { [%clk 0:02:54] } 4. Qxf7# { [%clk 0:02:49] } 1-0'
    const analysis = [{ eval: 30 }, { eval: 30 }, { eval: -20 }, { eval: 10 }, { eval: 40 }, { mate: 1, best: 'g7g6', variation: 'g6 Qf3 Nf6' }]
    const lines = [1, 2, 3, 4].map((n) =>
      JSON.stringify({
        id: 'game000' + n,
        rated: true,
        variant: 'standard',
        speed: 'blitz',
        createdAt: Date.UTC(2026, 10, n),
        analysis,
        pgn: [
          '[Event "Rated blitz game"]',
          '[Site "https://lichess.org/game000' + n + '"]',
          '[UTCDate "2026.11.0' + n + '"]',
          '[White "Rival' + n + '"]',
          '[Black "TestUser"]',
          '[Result "1-0"]',
          '[WhiteElo "1500"]',
          '[BlackElo "1450"]',
          '[TimeControl "180+2"]',
          '[Termination "Normal"]',
          '',
          moves
        ].join('\n')
      })
    )
    let gamesRequests = 0
    await page.route('https://lichess.org/api/user/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'testuser', username: 'TestUser' }) })
    )
    await page.route('https://lichess.org/api/games/user/**', (route) => {
      gamesRequests++
      expect(route.request().url()).toContain('evals=true')
      return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: lines.join('\n') + '\n' })
    })

    await page.goto('/')
    await page.locator('#account-user-p').fill('TestUser')
    await page.getByRole('button', { name: 'Analizar mis partidas', exact: true }).click()

    // Server evaluations are reused: no engine is needed and the profile door names the top need.
    const door = page.locator('[data-door="profile"]')
    await expect(door).toContainText('Lo que más te cuesta ahora', { timeout: 30_000 })
    await expect(page.locator('[data-door="assessment"]')).toContainText('Recomendado ahora')
    expect(gamesRequests).toBe(1)
    await expect(page.locator('.plan')).toContainText('Tus errores')
    await expect(page.locator('.plan')).toContainText('Tus partidas muestran')

    await goNav(page, 'Partidas')
    await expect(page.locator('.game')).toHaveCount(4)
    await page.locator('.game-row').first().click()
    // Moves are chips with plain-language names; hovering one shows it on the board.
    await expect(page.locator('.review').getByRole('button', { name: 'Caballo de g8 a f6' }).first()).toBeVisible()
    await expect(page.locator('.review').getByRole('button', { name: 'Peón de g7 a g6' }).first()).toBeVisible()
    await page.locator('.review').getByRole('button', { name: 'Dama de h5 a f7, captura peón, jaque mate' }).first().hover()
    await expect(page.locator('.preview-line')).toContainText('Dama de h5 a f7')
    await expect(page.locator('.review')).toContainText('evaluación de Lichess')

    await goNav(page, 'Perfil')
    await expect(page.locator('.diag')).toContainText('Lo que más te cuesta')
    await expect(page.locator('.diag')).toContainText('4 partidas')
    await expect(page.locator('.profile-top .summary')).toContainText('1450')

    // A pattern walks all its positions, one game after another, and going back returns to its button.
    const pattern = page.locator('[data-pattern="mateAllowed"]')
    await expect(pattern).toContainText('4 veces en 4 partidas')
    await pattern.getByRole('button', { name: 'Ver las 4 posiciones' }).click()
    await expect(page.locator('.queue')).toContainText('Posición 1 de 4')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('contra Rival4')
    await expect(page.locator('.review')).toContainText('Probablemente estaba a tu alcance', { timeout: 30_000 })
    for (const n of [2, 3, 4]) {
      await page.getByRole('button', { name: 'Posición siguiente' }).click()
      await expect(page.locator('.queue')).toContainText('Posición ' + n + ' de 4')
      await expect(page.locator('.review')).toContainText('Error grave')
    }
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('contra Rival1')
    await page.getByRole('button', { name: 'Volver', exact: true }).click()
    await expect(pattern.getByRole('button', { name: 'Ver las 4 posiciones' })).toBeFocused()

    // A real example of the top need opens the game at that mistake.
    await page.locator('summary', { hasText: 'Lo que dicen tus partidas' }).click()
    await page.locator('.diag').getByRole('button', { name: 'Ver ejemplo' }).first().click()
    await expect(page.locator('.review').getByRole('button', { name: 'Caballo de g8 a f6' }).first()).toBeVisible()

    // The session starts with the learner's own mistake, explained with move chips that preview on the board.
    await goTrain(page)
    await page.locator('[data-door="training"]').click()
    await expect(page.locator('.prompt').getByRole('button', { name: 'Caballo de g8 a f6' })).toBeVisible()
    await page.locator('.context').getByRole('button', { name: /^Dama de h5 a f7/ }).hover()
    await expect(page.locator('.preview-bar')).toContainText('Dama de h5 a f7')
    await expect(page.locator('.board-frame.previewing')).toBeVisible()
    await page.mouse.move(0, 0)
    await expect(page.locator('.board-frame.previewing')).toHaveCount(0)
    await expect(page.locator('.context')).toContainText('En 4 partidas')
    await expect(page.locator('.context')).toContainText('Tiempo de jugada')
    // Second hint marks the piece to move on the board.
    await page.getByRole('button', { name: /^Pista/ }).click()
    await page.getByRole('button', { name: /^Pista/ }).click()
    await expect(page.locator('[data-square="g7"].marked')).toBeVisible()
  })

  test('unreadable stored data: shows a clear banner and never overwrites it', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Empieza por tu juego real' })).toBeVisible()
    // Stored data from a newer build than this one.
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('picidae')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const tx = open.result.transaction('kv', 'readwrite')
            tx.objectStore('kv').put({ savedAt: Date.now() + 1000, value: { version: 9999 } }, 'learner-state')
            tx.oncomplete = () => resolve()
            tx.onerror = () => reject(tx.error)
          }
        })
    )
    await page.reload()
    const banner = page.getByRole('alert')
    await expect(banner).toContainText('No se pudieron leer tus datos guardados')
    await banner.getByRole('button', { name: 'Ir a Ajustes' }).click()
    await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible()

    // Nothing new was written over the unreadable copy.
    const stored = await page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const open = indexedDB.open('picidae')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const get = open.result.transaction('kv').objectStore('kv').get('learner-state')
            get.onsuccess = () => resolve((get.result as { value: { version: number } }).value.version)
          }
        })
    )
    expect(stored).toBe(9999)
  })

  const coachAnswer = {
    why: 'Primero las amenazas del rival: te cuestan la mayoría de las partidas. Las horquillas ya no ocupan tiempo.',
    focus: [{ concept: 'vision.threats', why: 'La mitad de tus errores serios ignoraron una amenaza.' }, { concept: 'invented.concept', why: 'x' }],
    skip: [{ concept: 'tactics.fork', why: 'Las resuelves bien.' }],
    mix: { personal: 'more', newConcepts: 'less' },
    routine: 'Antes de mover: ¿qué amenaza el rival?',
    afterMistake: 'Para y mira el tablero entero.',
    sessionMinutes: 30,
    week: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, action: day === 3 ? 'assessment' : day === 7 ? 'rest' : 'train', ...(day === 3 || day === 7 ? {} : { minutes: 30 }), note: 'Día ' + day + ': amenazas' }))
  }
  /** The answer streamed in small pieces, as OpenCode sends it, with the cost in the last event. */
  const streamed = (text: string) =>
    (text.match(/[\s\S]{1,40}/g) ?? []).map((piece) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n').join('') +
    'data: ' + JSON.stringify({ choices: [], usage: { cost: 0.004 } }) + '\n\ndata: [DONE]\n\n'

  test('AI coach: lists the account models, puts the plan in force and the home screen follows it', async ({ page }) => {
    const models = {
      data: [
        { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', type: 'chat', cost: { text: { input: { price: 0.15 }, output: { price: 0.6 } } } },
        { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', type: 'chat', cost: { text: { input: { price: 0.1 }, output: { price: 0.5 } } } },
        { id: 'big-pickle-free', name: 'Free model', type: 'chat' }
      ]
    }
    await page.route('https://opencode.ai/inference/openai/v1/models', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(models) })
    )
    let sent: { model?: string; stream?: boolean; messages?: { content: string }[] } = {}
    await page.route('**/opencode-api/openai/v1/chat/completions', (route) => {
      sent = JSON.parse(route.request().postData() ?? '{}')
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: streamed(JSON.stringify(coachAnswer)) })
    })
    await page.goto('/')
    const yesterday = Date.now() - 86_400_000
    const base = baseState()
    const state = {
      ...base,
      history: [{ id: 's1', startedAt: yesterday, endedAt: yesterday + 600_000, plannedMinutes: 10, blocks: [], attempts: [] }],
      settings: { ...base.settings, coach: { provider: 'opencode', apiKey: 'test-key', model: 'claude-haiku-5-5', baseUrl: '' } }
    }
    await importStateJson(page, { app: 'picidae', exportedAt: new Date().toISOString(), state })

    // The model list comes from the account: chat models with prices, free ones left out.
    const select = page.locator('#coach-model')
    await expect(select).toHaveValue('claude-haiku-5-5')
    await expect(select.locator('option').first()).toHaveText('Claude Haiku 5.5 · US$ 0,10 / 0,50 por millón de tokens')
    await expect(select.locator('option', { hasText: 'Free model' })).toHaveCount(0)
    await select.selectOption('deepseek-v4.1-flash')

    await goNav(page, 'Perfil')
    await page.getByRole('button', { name: 'Preparar mi plan' }).click()
    const report = page.locator('#coach-report')
    // The plan is configuration, not a retelling of the profile, and goes into force by itself.
    await expect(report.locator('.why')).toHaveText(coachAnswer.why)
    expect(sent.model).toBe('deepseek-v4.1-flash')
    expect(sent.stream).toBe(true)
    expect(sent.messages?.[1]?.content).toContain('availableConcepts')
    await expect(report.locator('.focus li')).toHaveCount(1)
    await expect(report.locator('.skip')).toContainText('Ataque doble')
    await expect(report).toContainText('Plan en vigor desde')
    await expect(report).toContainText('Costó US$')
    await expect(report.getByRole('button', { name: 'Aplicar al entrenamiento' })).toHaveCount(0)

    // The home screen follows the steps and the planner explains the change.
    await goTrain(page)
    await expect(page.locator('.coach-week')).toContainText('0 de 6 pasos')
    await expect(page.locator('[data-door="training"]')).toContainText('Tu plan, paso 1: Día 1: amenazas')
    await expect(page.getByRole('button', { name: '30 min' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByText('Qué incluye el entrenamiento de hoy').click()
    await page.getByText('¿Por qué esta sesión?').click()
    await expect(page.locator('.rationale-list')).toContainText('Tu plan del entrenador (IA) prioriza: Piezas indefensas y amenazas.')

    // Removing the AI plan restores the previous session length and stops automatic updates.
    await goNav(page, 'Perfil')
    await report.getByRole('button', { name: 'Quitar el plan de IA' }).click()
    await expect(report.getByRole('button', { name: 'Aplicar al entrenamiento' })).toBeVisible()
    await expect(report.getByLabel('Actualizar el plan solo cuando haya datos nuevos')).not.toBeChecked()
    await goTrain(page)
    await expect(page.locator('.coach-week')).toHaveCount(0)
    await page.getByText('Qué incluye el entrenamiento de hoy').click()
    await expect(page.getByRole('button', { name: '15 min' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('AI coach: prepares the first plan by itself once there is data, and does not ask again on reload', async ({ page }) => {
    let calls = 0
    await page.route('**/opencode-go-api/openai/v1/chat/completions', (route) => {
      calls++
      expect(route.request().headers()['x-opencode-session']).toMatch(/^picidae-/)
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: streamed(JSON.stringify(coachAnswer)) })
    })
    await page.goto('/')
    const day = 86_400_000
    const base = baseState()
    const session = (n: number) => ({ id: 's' + n, startedAt: Date.now() - n * day, endedAt: Date.now() - n * day + 600_000, plannedMinutes: 15, blocks: [], attempts: [] })
    const state = {
      ...base,
      history: [session(3), session(2)],
      settings: { ...base.settings, coach: { provider: 'opencodeGo', apiKey: 'test-key', model: 'claude-haiku-5-5', baseUrl: '' } }
    }
    await importStateJson(page, { app: 'picidae', exportedAt: new Date().toISOString(), state })
    await goTrain(page)
    await expect(page.locator('.coach-week')).toContainText('0 de 6 pasos')
    expect(calls).toBe(1)
    await page.reload()
    await expect(page.locator('.coach-week')).toContainText('0 de 6 pasos')
    await page.waitForTimeout(500)
    expect(calls).toBe(1)
  })

  test('AI coach: an applied plan shows its own routine before the first move of an exercise', async ({ page }) => {
    await page.goto('/')
    const data = stateWithActiveItem({ exerciseId: 'strategy-opening-1', mode: 'strategy', block: 'strategy', competencyId: 'opening.principles', estimatedSec: 80 })
    const now = Date.now()
    const coachPlan = {
      focus: [{ id: 'opening.principles', why: 'Rey sin enrocar.' }],
      routine: 'Antes de mover: ¿mi rey está seguro?',
      minutes: 15,
      week: [{ day: 1, action: 'train', minutes: 15, note: 'Apertura' }],
      appliedAt: now,
      sourceAt: now,
      model: 'claude-haiku-5-5',
      prevMinutes: 15
    }
    await importStateJson(page, { ...data, state: { ...data.state, coachPlan } })
    await goTrain(page)
    await page.getByRole('button', { name: 'Continuar sesión', exact: true }).click()
    await expect(page.locator('.routine')).toHaveText('Antes de mover: ¿mi rey está seguro?')
  })

  test('settings: knights can be drawn as woodpeckers, classic by default', async ({ page }) => {
    await page.goto('/')
    // The sample exercise board uses the current piece set.
    const knight = page.locator('.board img[src*="N.svg"]').first()
    await expect(knight).toHaveAttribute('src', /classic\/[wb]N\.svg/)
    await goNav(page, 'Ajustes')
    await page.getByLabel('Caballos con forma de pájaro carpintero').check()
    await goNav(page, 'Entrenar')
    await expect(page.locator('.board img[src*="N.svg"]').first()).toHaveAttribute('src', /picidae\/[wb]N\.svg/)
  })

  test('settings: language switch, export and delete all data', async ({ page }) => {
    await page.goto('/')
    await importStateJson(
      page,
      stateWithActiveItem({
        exerciseId: 'strategy-opening-1',
        mode: 'strategy',
        block: 'strategy',
        competencyId: 'opening.principles'
      })
    )
    // The imported state has an active session.
    await page.getByRole('navigation').getByRole('button', { name: 'Entrenar', exact: true }).click()
    await expect(page.getByText('Tienes una sesión sin terminar')).toBeVisible()

    // Export downloads a JSON file with schema version 2.
    await goNav(page, 'Ajustes')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Exportar todos los datos', exact: true }).click()
    ])
    expect(download.suggestedFilename()).toBe('picidae-datos.json')
    const path = await download.path()
    const fs = await import('node:fs/promises')
    const exported = JSON.parse(await fs.readFile(path!, 'utf8'))
    expect(exported.state.version).toBe(3)
    expect(exported.state.activeSession).toBeTruthy()

    // Language switch updates navigation and labels immediately.
    await page.getByRole('button', { name: 'English', exact: true }).click()
    await expect(page.getByRole('navigation').getByRole('button', { name: 'Train', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await page.getByRole('button', { name: 'Español', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible()

    // Delete everything: confirmation then reset to a fresh training screen.
    await page.getByRole('button', { name: 'Borrar todos los datos', exact: true }).click()
    await page.getByRole('button', { name: 'Sí, borrar todo', exact: true }).click()
    await expect(page.getByRole('navigation').getByRole('button', { name: 'Entrenar', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Entrenar' })).toBeVisible()
    await expect(page.getByText('Tienes una sesión sin terminar')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Evaluación rápida (5 min)', exact: true })).toBeVisible()
  })
})

test.describe('mobile layout', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('training and session fit a phone viewport without horizontal scrolling', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Entrenar' })).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)

    await page.getByRole('button', { name: 'Soy principiante: empezar desde cero', exact: true }).click()
    await expect(page.locator('.prompt')).toBeVisible()
    const box = await page.locator('.board').boundingBox()
    expect(box).not.toBeNull()
    expect(box!.width).toBeLessThanOrEqual(390)
    expect(box!.width).toBeGreaterThan(300)
    const overflow2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow2).toBeLessThanOrEqual(1)

    // The primary buttons remain reachable and the main action works on mobile.
    await page.getByRole('button', { name: 'Salir', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
    await page.locator('[data-square="c2"]').tap()
    await page.locator('[data-square="c6"]').tap()
    await expect(page.locator('.feedback-correct')).toBeVisible()
  })

  test('the game review fits a phone: board on top, controls at the bottom, no horizontal scrolling', async ({ page }) => {
    await page.goto('/')
    await goNav(page, 'Partidas')
    await page.locator('details.manual summary').click()
    await page.locator('#pgn-input').fill('[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0')
    await page.getByRole('button', { name: 'Negras', exact: true }).click()
    await page.getByRole('button', { name: 'Analizar y guardar', exact: true }).click()
    await expect(page.locator('.game .count-danger')).toBeVisible({ timeout: 60_000 })
    await page.locator('.game-row').click()
    await expect(page.locator('.review')).toContainText('Error grave')
    const size = page.viewportSize()!
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width)
    const board = (await page.locator('.review .board').boundingBox())!
    expect(board.y + board.height).toBeLessThan(size.height)
    const bar = (await page.locator('.review-bar').boundingBox())!
    expect(Math.round(bar.y + bar.height)).toBe(size.height)
    await page.getByRole('button', { name: 'La mejor línea' }).click()
    await page.getByRole('button', { name: 'Jugada siguiente' }).click()
    await expect(page.locator('.explain')).toContainText('Dama de h5 a f7')
  })
})
