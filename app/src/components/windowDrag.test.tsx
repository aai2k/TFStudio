import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../constants/colorPalettes.js';
import en from '../constants/locales/en.js';
import { DesignProvider } from '../state/DesignContext.js';
import { makeDefaultDesign } from '../utils/io/newDesign.js';
import { DockingLayout } from './docking/DockingLayout.js';
import { TitleBar } from './TitleBar.js';
import { Toolbar } from './Toolbar.js';
import { PickerDropdown } from './ui/PickerDropdown.js';
import menuIcon from '../../src-tauri/icons/32x32.png';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
});

it.each(['linux', 'win32', 'darwin'])('keeps the design name semibold on %s', platform => {
    vi.stubGlobal('electronAPI', { platform });
    render(<TitleBar c={getPalette()} t={en} onToolAction={vi.fn()} onMenuAction={vi.fn()}
        activeDesign={{ name: 'Test design' }} quickAccess={[]} isMaximized={false} isDirty={false} />);
    const style = screen.getByTitle('Test design').parentElement!.style;
    expect(style.fontWeight).toBe('600');
    expect(style.fontFamily.includes('Adwaita Sans')).toBe(platform === 'linux');
});

it('keeps the unsaved marker independent of font and title length', () => {
    const props = { c: getPalette(), t: en, onToolAction: vi.fn(), onMenuAction: vi.fn(),
        activeDesign: { name: 'Long design '.repeat(60).trim() }, quickAccess: [] };
    const { rerender } = render(<TitleBar {...props} isMaximized={false} isDirty />);
    const marker = screen.getByRole('img', { name: en.explorer.unsavedChanges });
    expect(marker.textContent).toBe('');
    expect(marker.style.width).toBe('6px');
    expect(marker.style.width).toBe(marker.style.height);
    expect(marker.style.flexShrink).toBe('0');
    const name = screen.getByTitle(props.activeDesign.name);
    expect(name.style.textOverflow).toBe('ellipsis');
    expect(name.parentElement?.style.lineHeight).toBe('17px');
    rerender(<TitleBar {...props} isMaximized={false} isDirty={false} />);
    expect(screen.queryByLabelText(en.explorer.unsavedChanges)).toBeNull();
});

it('gives the native host the title and empty ribbon space, keeping the overflow and search interactive', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(26);
    const props = { c: getPalette(), t: en, onToolAction: vi.fn(), onMenuAction: vi.fn() };
    const { container } = render(<DesignProvider>
        <TitleBar {...props} isMaximized={false} isDirty={false} activeDesign={{ name: 'Test design' }} quickAccess={['save', 'new-design']} />
        <Toolbar {...props} />
    </DesignProvider>);
    const region = 'data-tauri-drag-region';
    const title = screen.getByText('Test design').closest('[' + region + ']')!;
    expect(title.getAttribute(region)).toBe('deep');
    expect(title.contains(container.querySelector('.tf-quick-access'))).toBe(true);
    expect(title.querySelector('details')?.getAttribute(region)).toBe('false');
    const strip = container.querySelector<HTMLElement>('.tf-ribbon-tabs')!;
    expect(screen.getByTitle('TFStudio').querySelector('img')?.getAttribute('src')).toBe(menuIcon);
    expect(strip.getAttribute(region)).toBe('true');
    const spacer = [...strip.children].find(node => (node as HTMLElement).style.flexGrow === '1')!;
    expect(spacer.getAttribute(region)).toBe('true');
    expect(strip.querySelector('input')!.hasAttribute(region)).toBe(false);
    expect(strip.querySelector('button[' + region + ']')).toBeNull();
    const body = container.querySelector<HTMLElement>('.tf-ribbon')!;
    const blank = body.lastElementChild as HTMLElement;
    expect(blank.getAttribute(region)).toBe('true');
    expect(blank.style.flexGrow).toBe('1');
    expect(body.hasAttribute(region)).toBe(false);
    expect(body.querySelector('button')!.closest('[' + region + ']')).toBeNull();
});

it('dismisses open menus even when Tauri consumes title or ribbon presses', () => {
    const c = getPalette();
    const hostDrag = (event: MouseEvent) => {
        if ((event.target as Element).hasAttribute('data-tauri-drag-region')) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    };
    document.addEventListener('mousedown', hostDrag);
    try {
        const { container } = render(<DesignProvider>
            <div data-tauri-drag-region="deep">Title</div>
            <Toolbar c={c} t={en} onToolAction={vi.fn()} onMenuAction={vi.fn()} />
            <PickerDropdown value="Zr" onChange={vi.fn()} c={c} triggerLabel="Material" autoOpen
                search={() => [{ id: 'Zr', label: 'ZrO2P' }]}
                searchPlaceholder="Pick material" allLabel="All" emptyText="Empty" />
        </DesignProvider>);
        const title = screen.getByText('Title');
        fireEvent.mouseDown(screen.getByPlaceholderText('Pick material'));
        expect(screen.getByText('ZrO2P')).toBeTruthy();
        fireEvent.mouseDown(title);
        expect(screen.queryByText('ZrO2P')).toBeNull();
        fireEvent.click(screen.getByTitle('TFStudio'));
        expect(screen.getByText(en.menu.layoutFilterDesign)).toBeTruthy();
        fireEvent.mouseDown(container.querySelector('.tf-ribbon-tabs')!);
        expect(screen.queryByText(en.menu.layoutFilterDesign)).toBeNull();
        fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Design' } });
        expect(container.querySelector('.tf-ribbon-search-hit')).toBeTruthy();
        fireEvent.mouseDown(title);
        expect(container.querySelector('.tf-ribbon-search-hit')).toBeNull();
    } finally {
        document.removeEventListener('mousedown', hostDrag);
    }
});

it('shows the new design prompt in an empty workspace only when no design is active', () => {
    const design = makeDefaultDesign();
    const designs = { [design.id]: design };
    const create = vi.fn();
    const workspace = (activeDesignId: string | null) =>
        <DesignProvider designs={designs} activeDesignId={activeDesignId} onDesignChange={vi.fn()}
            getDesignState={() => ({ designs, activeDesignId })}>
            <DockingLayout c={getPalette()} theme="Light" t={en} locale="en" onCreateProject={create} />
        </DesignProvider>;
    const { rerender } = render(workspace(design.id));
    expect(screen.queryByText(en.docking.empty.hint)).toBeNull();
    expect(screen.queryByRole('button', { name: en.docking.empty.createProject })).toBeNull();
    rerender(workspace(null));
    expect(screen.getByText(en.docking.empty.hint)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: en.docking.empty.createProject }));
    expect(create).toHaveBeenCalledOnce();
});
