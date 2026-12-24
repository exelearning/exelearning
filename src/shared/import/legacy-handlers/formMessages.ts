import { legacyLanguage } from '../legacyLanguage';
import { FORM_LABELS } from './formMessages.generated';
import { getTrueFalseMessages } from './trueFalseMessages';

/** Match the Form editor's content messages, including its shared game controls. */
export function getFormMessages(language: string) {
    const common = getTrueFalseMessages(language);
    const locale = legacyLanguage(language);
    const labels = Object.hasOwn(FORM_LABELS, locale)
        ? FORM_LABELS[locale as keyof typeof FORM_LABELS]
        : FORM_LABELS.en;
    return {
        ...labels,
        msgStartGame: common.msgStartGame,
        msgPlayStart: common.msgStartGame,
        msgScoreScorm: common.msgScoreScorm,
        msgEndGameScore: common.msgEndGameScore,
        msgScore: common.msgScore,
        msgWeight: common.msgWeight,
        msgYouLastScore: common.msgYouLastScore,
        msgOnlySaveScore: common.msgOnlySaveScore,
        msgOnlySave: common.msgOnlySave,
        msgOnlySaveAuto: common.msgOnlySaveAuto,
        msgSaveAuto: common.msgSaveAuto,
        msgSeveralScore: common.msgSeveralScore,
        msgPlaySeveralTimes: common.msgPlaySeveralTimes,
        msgActityComply: common.msgActityComply,
        msgUncompletedActivity: common.msgUncompletedActivity,
        msgSuccessfulActivity: common.msgSuccessfulActivity,
        msgUnsuccessfulActivity: common.msgUnsuccessfulActivity,
        msgTime: common.msgTime,
        msgCheck: common.msgCheck,
        msgTrue: common.msgTrue,
        msgFalse: common.msgFalse,
        msgNext: common.msgNext,
        msgPrevious: common.msgPrevious,
        msgSuggestion: common.msgSuggestion,
        msgOk: common.msgOk,
        msgKO: common.msgKO,
        msgHide: common.msgHide,
    };
}
