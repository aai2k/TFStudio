import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../constants/colorPalettes.js';
import en from '../constants/locales/en.js';
import { localeSources } from '../constants/locales/index.js';
import { buildTutorials } from '../utils/samples/tutorials.js';
import { TutorialPlayer } from './TutorialPlayer.js';
import { ResultsSection } from './ui/ResultsSection.js';
import { useTargetRect } from './useTargetRect.js';

const c = getPalette('Light');
const lessons = buildTutorials();
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

it('matches every lesson to a starter design and all its translated steps', () => {
    for (const { tutorials } of Object.values(localeSources)) {
        for (const { key, steps } of lessons) {
            const text = tutorials.lessons[key as keyof typeof tutorials.lessons];
            expect(text.designName).toBeTruthy();
            expect(text.steps, key).toHaveLength(steps.length);
        }
    }
});

function place(element: Element, x: number, y = 10) {
    element.getBoundingClientRect = () => new DOMRect(x, y, 60, 20);
}

it('tracks Cleaner Apply past a retained Needle tab and falls back while Apply is hidden', () => {
    vi.useFakeTimers();
    const step = lessons.find(l => l.key === 'multipassband')!.steps.find(s => 'tool' in s && s.tool === 'design-cleaner')!;
    const { container } = render(<div data-tutorial-tool="design-cleaner">
        <div inert aria-hidden="true" style={{ visibility: 'hidden' }}><button data-tour="run">Run</button></div>
        <button data-tour="run">Apply</button>
    </div>);
    const panel = container.firstElementChild!;
    const apply = screen.getByText('Apply');
    place(panel, 0);
    place(screen.getByText('Run'), 10);
    place(apply, 500);
    const { result } = renderHook(() => useTargetRect(step.selector));
    expect(result.current?.element).toBe(apply);
    expect(result.current?.left).toBe(500);
    apply.style.visibility = 'hidden';
    act(() => vi.advanceTimersByTime(250));
    expect(result.current?.element).toBe(panel);
});

it('rings the visible thickness cells together and skips hidden rows', () => {
    const { container } = render(<div data-tutorial-tool="design-editor">
        <div inert><span data-tour="thickness" /></div>
        <span data-tour="thickness" /><span data-tour="thickness" />
    </div>);
    const step = lessons.find(l => l.key === 'vCoat')!.steps.find(s => 'tool' in s && s.tool === 'design-editor')!;
    container.querySelectorAll('span').forEach((el, i) => place(el, 20, i * 30));
    const { result } = renderHook(() => useTargetRect(step.selector));
    expect(result.current).toMatchObject({ top: 30, bottom: 80 });
});

it('points to the collapsed Errors section before the relative thickness field', () => {
    vi.useFakeTimers();
    const step = lessons.find(l => l.key === 'thicknessErrors')!.steps.find(s => JSON.stringify(s.selector)?.includes('sigma-rel'))!;
    const draw = (open: boolean) => <div data-tutorial-tool="error-analysis">
        <ResultsSection c={c} label="Errors" tour="errors" open={open} setOpen={vi.fn()}>
            <input data-tour="sigma-rel" />
        </ResultsSection>
    </div>;
    const view = render(draw(false));
    const toggle = screen.getByRole('button');
    place(toggle, 10);
    const { result } = renderHook(() => useTargetRect(step.selector));
    expect(result.current?.element).toBe(toggle);
    view.rerender(draw(true));
    const field = screen.getByRole('textbox');
    place(field, 200);
    act(() => vi.advanceTimersByTime(250));
    expect(result.current?.element).toBe(field);
});

it('follows Stack Formula from the Setup tab into the open dialog', () => {
    vi.useFakeTimers();
    const { container } = render(<>
        <button data-tour="ribbon-tab-setup">Setup</button>
        <button data-tour="ribbon-button-stack-formula">Formula</button>
        <textarea data-tour="stack-formula-input" />
    </>);
    const [setup, formula, field] = Array.from(container.children);
    const step = lessons.find(l => l.key === 'mirror')!.steps.find(s => 'gate' in s && s.gate)!;
    place(setup!, 50);
    const { result } = renderHook(() => useTargetRect(step.selector));
    expect(result.current?.element).toBe(setup);
    place(formula!, 500);
    act(() => vi.advanceTimersByTime(250));
    expect(result.current?.element).toBe(formula);
    place(field!, 200);
    act(() => vi.advanceTimersByTime(250));
    expect(result.current?.element).toBe(field);
});

it('refocuses tools on Back and Next without repeating setup or blocking a completed step', () => {
    const onAction = vi.fn();
    const lesson = { key: 'test', title: 'Test', steps: [
        { loadDesign: vi.fn() },
        { tool: 'needle', prep: vi.fn(), gate: { minLayers: 40 } },
        { tool: 'design-editor' },
        { tool: 'design-cleaner' },
    ] };
    const draw = (count: number) => <TutorialPlayer c={c} t={en} lesson={lesson} onAction={onAction}
        frontLayers={Array.from({ length: count }, () => ({ thickness: 10 }))} />;
    const view = render(draw(1));
    click('Next');
    expect(screen.getByText('Next')).toBeDisabled();
    view.rerender(draw(59));
    click('Next');
    click('Next');
    view.rerender(draw(39));
    click('Back');
    expect(onAction).toHaveBeenLastCalledWith({ tool: 'design-editor' });
    click('Back');
    expect(onAction).toHaveBeenLastCalledWith({ tool: 'needle' });
    expect(screen.getByText('Next')).toBeEnabled();
    click('Back');
    click('Next');
    click('Next');
    expect(onAction).toHaveBeenLastCalledWith({ tool: 'design-editor' });
    expect(onAction.mock.calls.filter(([action]) => action.loadDesign)).toHaveLength(1);
    expect(onAction.mock.calls.filter(([action]) => action.prep)).toHaveLength(1);
});

it('hides the coach under the lesson list and resumes at the same step', () => {
    const lesson = { key: 'test', title: 'Test', steps: [{}, { title: 'Continue here' }] };
    const draw = (hidden: boolean) => <TutorialPlayer c={c} t={en} lesson={lesson} hidden={hidden} />;
    const view = render(draw(false));
    click('Next');
    view.rerender(draw(true));
    expect(screen.getByText('Continue here')).not.toBeVisible();
    view.rerender(draw(false));
    expect(screen.getByText('Continue here')).toBeVisible();
});

it('recognizes refinement that redistributes thickness without changing the stack total', () => {
    const lesson = { key: 'refine', title: 'Refine', steps: [{}, { gate: 'changed' as const }] };
    const draw = (...values: number[]) => <TutorialPlayer c={c} t={en} lesson={lesson}
        frontLayers={values.map(thickness => ({ thickness }))} />;
    const view = render(draw(40, 60));
    click('Next');
    expect(screen.getByText('Finish')).toBeDisabled();
    view.rerender(draw(40, 60));
    expect(screen.getByText('Finish')).toBeDisabled();
    view.rerender(draw(40.2, 59.8));
    expect(screen.getByText('Finish')).toBeEnabled();
});
