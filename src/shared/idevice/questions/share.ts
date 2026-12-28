/** A share of the questions of an activity, as the "Percentage of questions" of the classic iDevices. */

/** How many questions that is: at least one, if there is any. */
export const shareCount = (total: number, percentage: number): number =>
    Math.min(total, Math.max(1, Math.round((percentage * total) / 100)));

/** The first ones of a list. To choose them at random, shuffle it before. */
export const shareOf = <T>(questions: T[], percentage: number): T[] =>
    questions.slice(0, shareCount(questions.length, percentage));
