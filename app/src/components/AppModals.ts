/**
 * Everything the shell draws on top of the workspace: the settings and about
 * dialogs, the wizards that build a design, the welcome screen with the tour
 * and the tutorials, the prompt dialog and the message strip.
 *
 * Each one is its own fixed-position overlay, so they are siblings of the
 * workspace rather than children of any pane.
 */

import { MessageNotification } from './ui/MessageNotification.js';
import { SettingsModal } from './dialogs/settings/SettingsModal.js';
import { InputDialog } from './dialogs/InputDialog.js';
import { AboutDialog } from './dialogs/AboutDialog.js';
import { DesignImportDialog } from './dialogs/designImport/DesignImportDialog.js';
import { FilterDesignWizard } from './windows/optimization/filterDesignWizard/FilterDesignWizard.js';
import { StackFormulaDialog } from './windows/design/stackFormula/StackFormulaDialog.js';
import { EdgeFilterDialog } from './windows/design/edgeFilter/EdgeFilterDialog.js';
import { MonitoringDialog } from './windows/simulation/monitoring/MonitoringDialog.js';
import { WelcomeScreen } from './dialogs/WelcomeScreen.js';
import { GuidedTour } from './GuidedTour.js';
import { TutorialsBrowser } from './dialogs/TutorialsBrowser.js';
import { TutorialPlayer } from './TutorialPlayer.js';
import type { useAppSettings } from '../hooks/useAppSettings.js';
import type { useAppDialogs } from '../hooks/useAppDialogs.js';
import type { useWelcomeAndTutorials } from '../hooks/useWelcomeAndTutorials.js';
import type { useProjectTree } from '../hooks/useProjectTree.js';
import type { useNoticeStack } from './ui/MessageNotification.js';

declare const React: typeof import('react');
type Settings = ReturnType<typeof useAppSettings>;
type Notices = ReturnType<typeof useNoticeStack>;
type Props = {
    c: Settings['c']; t: Settings['t']; settings: Settings;
    dialogs: ReturnType<typeof useAppDialogs>; welcome: ReturnType<typeof useWelcomeAndTutorials>;
    project: ReturnType<typeof useProjectTree>; activeDesignId: string | null;
    frontLayers?: Parameters<typeof TutorialPlayer>[0]['frontLayers']; onUserPathChanged: () => Promise<void>;
    inputDialog: Parameters<typeof InputDialog>[0]['inputDialog'];
    messageNotifications: Notices['notices']; onDismissMessage: Notices['dismiss'];
};
const { createElement: h, Fragment } = React;

export function AppModals({
    c, t, settings, dialogs, welcome, project,
    frontLayers, onUserPathChanged,
    inputDialog, messageNotifications, onDismissMessage,
}: Props) {
    return h(Fragment, null,
        dialogs.showSettings && h(SettingsModal, {
            c, t,
            initialCategory: typeof dialogs.showSettings === 'string' ? dialogs.showSettings : undefined,
            theme: settings.theme, setTheme: settings.setTheme,
            locale: settings.locale, setLocale: settings.setLocale,
            updateCheckEnabled: settings.updateCheckEnabled,
            setUpdateCheckEnabled: settings.setUpdateCheckEnabled,
            liveBridge: settings.liveBridge, setLiveBridge: settings.setLiveBridge,
            liveBridgeStatus: settings.liveBridgeStatus,
            pythonPath: settings.pythonPath, setPythonPath: settings.setPythonPath,
            onUserPathChanged,
            // A move reloads every design from the new folder without its
            // unsaved copy, so the unsaved designs are saved before it.
            countUnsavedDesigns: project.countUnsavedDesigns,
            saveUnsavedDesigns: project.saveUnsavedDesigns,
            ribbonStyle: settings.ribbonStyle, setRibbonStyle: settings.setRibbonStyle,
            ribbonLayout: settings.ribbonLayout, setRibbonLayout: settings.setRibbonLayout,
            quickAccess: settings.quickAccess, setQuickAccess: settings.setQuickAccess,
            customThemes: settings.customThemes,
            onImportTheme: settings.importThemeFromVscode,
            onDeleteTheme: settings.deleteCustomTheme,
            onClose: () => dialogs.setShowSettings(false),
        }),
        dialogs.showAbout && h(AboutDialog, {
            c, t,
            gamesUnlocked: settings.gamesUnlocked,
            onUnlockGames: settings.unlockGames,
            onClose: () => dialogs.setShowAbout(false),
        }),
        project.designImport && h(DesignImportDialog, {
            c, t,
            fileImport: project.designImport as unknown as Parameters<typeof DesignImportDialog>[0]['fileImport'],
            setFileImport: project.setDesignImport as unknown as Parameters<typeof DesignImportDialog>[0]['setFileImport'],
            folders: project.folders,
            defaultFolderId: project.selectedFolder?.id,
            onCommit: project.commitDesignImport,
        }),
        dialogs.showFilterDesign && h(FilterDesignWizard, {
            c, t,
            folderName: project.selectedFolder?.name,
            onClose: () => dialogs.setShowFilterDesign(false),
            onGenerate: (design) => { project.addItemFromDesign(design as Parameters<typeof project.addItemFromDesign>[0]); },
        }),
        dialogs.showStackFormula && h(StackFormulaDialog, {
            c, t,
            folderName: project.selectedFolder?.name,
            seed: dialogs.showStackFormula === true ? undefined : dialogs.showStackFormula,
            onClose: () => dialogs.setShowStackFormula(false),
            onCreate: (design) => { project.addItemFromDesign(design); },
        }),
        dialogs.showEdgeFilter && h(EdgeFilterDialog, {
            c, t,
            folderName: project.selectedFolder?.name,
            onClose: () => dialogs.setShowEdgeFilter(false),
            onCreate: (design) => { project.addItemFromDesign(design); },
            onOpenFormula: (seed) => { dialogs.setShowEdgeFilter(false); dialogs.setShowStackFormula(seed); },
        }),
        dialogs.showBBM && h(MonitoringDialog, {
            c, t, simulator: 'broadband', onClose: () => dialogs.setShowBBM(false),
        }),
        dialogs.showMono && h(MonitoringDialog, {
            c, t, simulator: 'monochromatic', onClose: () => dialogs.setShowMono(false),
        }),
        // ── First-run welcome screen + guided tour ──
        welcome.showWelcome && h(WelcomeScreen, {
            c, t,
            samples: welcome.sampleDesigns,
            ribbonStyle: settings.ribbonStyle, setRibbonStyle: settings.setRibbonStyle,
            ribbonLayout: settings.ribbonLayout, setRibbonLayout: settings.setRibbonLayout,
            theme: settings.theme, setTheme: settings.setTheme,
            locale: settings.locale, setLocale: settings.setLocale,
            onNewDesign:  welcome.welcomeNewDesign,
            onOpenSample: welcome.welcomeOpenSample as unknown as Parameters<typeof WelcomeScreen>[0]['onOpenSample'],
            onDocs:       welcome.welcomeDocs,
            onTour:       welcome.startTour,
            onTutorials:  welcome.openTutorials,
            onClose:      welcome.closeWelcome,
        }),
        welcome.showTour && h(GuidedTour, {
            c, t,
            onClose: () => welcome.setShowTour(false),
        }),
        welcome.showTutorials && h(TutorialsBrowser, {
            c, t,
            lessons: welcome.tutorials,
            doneKeys: welcome.tutorialsDone,
            onStart: welcome.startLesson,
            onClose: () => welcome.setShowTutorials(false),
        }),
        // Keyed by lesson, so the next lesson starts on its own first step.
        welcome.activeTutorial && h(TutorialPlayer, {
            key: welcome.activeTutorial.key,
            hidden: welcome.showTutorials || welcome.showTour || welcome.showWelcome,
            c, t,
            lesson: welcome.activeTutorial as unknown as Parameters<typeof TutorialPlayer>[0]['lesson'],
            nextLesson: welcome.nextLesson as Parameters<typeof TutorialPlayer>[0]['nextLesson'],
            frontLayers,
            onAction: welcome.onTutorialAction as unknown as Parameters<typeof TutorialPlayer>[0]['onAction'],
            onComplete: welcome.markTutorialDone,
            onClose: () => welcome.setActiveTutorial(null),
            onStartLesson: welcome.startLesson,
        }),
        h(InputDialog, { inputDialog, c, t }),
        // The notices stack upward from the corner in the order they were
        // raised, the latest on top. Each is keyed by its own id, so it keeps
        // its own show and close timers while the ones around it come and go.
        messageNotifications.length > 0 && h('div', {
            style: {
                position: 'fixed', bottom: '16px', right: '16px', zIndex: 9999,
                display: 'flex', flexDirection: 'column-reverse', gap: '8px',
            },
        }, messageNotifications.map(notice => h(MessageNotification, {
            key: notice.id,
            c,
            message: notice.message,
            type: notice.type,
            duration: notice.duration,
            onClose: () => onDismissMessage(notice.id),
        })))
    );
}
