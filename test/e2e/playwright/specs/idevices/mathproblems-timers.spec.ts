import { expect, test } from '../../fixtures/auth.fixture';
import {
    expectClockKeptToItsGame,
    openPage,
    projectWithTwoCopies,
    storedIdevice,
} from '../../helpers/idevice-clock-helpers';

test('Math problems keep each clock to its own game across pages', async ({
    authenticatedPage: page,
    createProject,
}) => {
    await expectClockKeptToItsGame(page, createProject, {
        type: 'mathproblems',
        html: storedIdevice('mathproblems').html,
        dataGame: 'mathproblems',
        setTime: data => {
            data.showMinimize = false;
            if (data.itinerary) data.itinerary.showCodeAccess = false;
            // Four minutes a problem, far from the few seconds the first game is left with.
            for (const question of data.questions) question.time = 240;
        },
        start: '#mthpStartGame-0',
        clock: '#mthpPTime-0',
        container: '#mthpMainContainer-0',
        counter: '$eXeMathProblems.options[0].counter',
        // Starting writes 00:00 once, before the first problem sets its time.
        ownTime: /^(00:00|0[34]:\d\d)$/,
        over: '$eXeMathProblems.options[0].gameOver',
    });
});

// The wait that shows a solution went on after leaving the page, and it ended
// the game of the next one.
test('Math problems keep the solution of a game to its own page', async ({
    authenticatedPage: page,
    createProject,
}) => {
    const SOLUTION_SECONDS = 6;
    await projectWithTwoCopies(page, createProject, {
        type: 'mathproblems',
        html: storedIdevice('mathproblems').html,
        dataGame: 'mathproblems',
        change: (data, copy) => {
            data.showMinimize = false;
            if (data.itinerary) data.itinerary.showCodeAccess = false;
            data.showSolution = true;
            data.timeShowSolution = SOLUTION_SECONDS;
            // The first game ends with its only answer.
            if (copy === 0) data.questions = data.questions.slice(0, 1);
            for (const question of data.questions) question.time = 240;
        },
    });

    await openPage(page, 'First game', '#mthpStartGame-0');
    await page.locator('#mthpStartGame-0').click();
    await page.locator('#mthpEdAnswer-0').fill('1');
    await page.locator('#mathBtnReply-0').click();
    await expect(page.locator('#mthpEdAnswer-0')).toBeDisabled();

    await openPage(page, 'Second game', '#mthpStartGame-0');
    await page.locator('#mthpStartGame-0').click();
    await expect(page.locator('#mthpEdAnswer-0')).toBeVisible();
    await page.waitForTimeout((SOLUTION_SECONDS + 1) * 1000);

    await expect(page.locator('#mthpEdAnswer-0')).toBeVisible();
    await expect(page.locator('#mthpStartGame-0')).toBeHidden();
});
