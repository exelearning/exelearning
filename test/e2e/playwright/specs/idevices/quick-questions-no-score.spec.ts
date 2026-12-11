import { expect, type Page } from '@playwright/test';
import { test } from '../../fixtures/auth.fixture';
import { openPage, projectWithTwoCopies, storedIdevice } from '../../helpers/idevice-clock-helpers';

/**
 * "No score" (gameMode 2) hides the scoreboard while the game runs, and must
 * hide the final score, hits and errors too. The end screen used to decide it
 * from how the game ended instead of from the score mode, so it always showed
 * them.
 */

interface QuizGame {
    type: string;
    dataGame: string;
    /** Where the stored questions are: Test keeps them in questionsGame, Select in selectsGame. */
    questions: string;
    /** Element id prefix, e.g. 'quext' for #quextStartGame-0. */
    prefix: string;
}

const GAMES: QuizGame[] = [
    { type: 'quick-questions', dataGame: 'quext', questions: 'questionsGame', prefix: 'quext' },
    {
        type: 'quick-questions-multiple-choice',
        dataGame: 'selecciona',
        questions: 'selectsGame',
        prefix: 'selecciona',
    },
];

const MODES = [
    { label: 'No score', gameMode: 2, scoreShown: false },
    { label: 'From 0 to 10', gameMode: 1, scoreShown: true },
];

/** Answer every question, picking each option in turn, until the end screen shows. */
async function playToTheEnd(page: Page, prefix: string): Promise<void> {
    const gameOver = page.locator(`#${prefix}GamerOver-0`);
    await page.locator(`#${prefix}StartGame-0`).click();
    for (let turn = 0; turn < 60 && !(await gameOver.isVisible()); turn++) {
        const options = page.locator(`#${prefix}OptionsDiv-0 a`);
        for (let index = 0; index < (await options.count()); index++) {
            const option = options.nth(index);
            if (await option.isVisible()) await option.click({ timeout: 2000 }).catch(() => undefined);
        }
        // Select asks to confirm an answer that takes several options.
        const answer = page.locator(`#${prefix}ButtonAnswer-0`);
        if (await answer.isVisible()) await answer.click({ timeout: 2000 }).catch(() => undefined);
        await page.waitForTimeout(1000);
    }
    await expect(gameOver).toBeVisible({ timeout: 30000 });
}

for (const game of GAMES) {
    for (const mode of MODES) {
        test(`${game.type}: the end screen ${mode.scoreShown ? 'shows' : 'hides'} the score in "${mode.label}"`, async ({
            authenticatedPage: page,
            createProject,
        }) => {
            test.setTimeout(120000);
            const errors = await projectWithTwoCopies(page, createProject, {
                type: game.type,
                html: storedIdevice(game.type).html,
                dataGame: game.dataGame,
                change: data => {
                    data.showMinimize = false;
                    data.itinerary.showCodeAccess = false;
                    data.gameMode = mode.gameMode;
                    data.useLives = false;
                    data.order = 0;
                    for (const question of data[game.questions]) {
                        question.type = 0;
                        question.time = 5;
                    }
                },
            });

            await openPage(page, 'First game', `#${game.prefix}StartGame-0`);
            const scoreboard = page.locator(`#${game.prefix}PScore-0`);
            await playToTheEnd(page, game.prefix);

            const finalLines = ['OverScore', 'OverHits', 'OverErrors'].map(line =>
                page.locator(`#${game.prefix}${line}-0`),
            );
            for (const line of finalLines) {
                if (mode.scoreShown) await expect(line).toBeVisible();
                else await expect(line).toBeHidden();
            }
            // The scoreboard during the game already followed the mode; the end screen now agrees with it.
            if (mode.scoreShown) await expect(scoreboard).toBeVisible();
            else await expect(scoreboard).toBeHidden();
            expect(errors, 'the page threw').toEqual([]);
        });
    }
}
