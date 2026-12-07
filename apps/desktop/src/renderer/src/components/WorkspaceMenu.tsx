import {
  createContext, useContext, useEffect, useId, useRef, useState,
  type Dispatch, type ReactNode, type SetStateAction
} from "react";

type MenuState = {
  activeMenu: string | null;
  setActiveMenu: Dispatch<SetStateAction<string | null>>;
};

const MenuContext = createContext<MenuState | null>(null);
const CLOSE_DELAY_MS = 140;
const menuControls = "button:not(:disabled), input:not(:disabled), select:not(:disabled)";

export function WorkspaceMenuBar({ label, children }: { label: string; children: ReactNode }) {
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  return <MenuContext.Provider value={{ activeMenu, setActiveMenu }}>
    <nav aria-label={label}>{children}</nav>
  </MenuContext.Provider>;
}

export function WorkspaceMenu({ label, className = "", children }: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const context = useContext(MenuContext);
  if (!context) throw new Error("WorkspaceMenu requires a WorkspaceMenuBar.");
  const { activeMenu, setActiveMenu } = context;
  const id = useId();
  const open = activeMenu === id;
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const switchedByMouse = useRef(false);
  const focusFirst = useRef(false);

  useEffect(() => {
    if (!open) {
      switchedByMouse.current = false;
      return;
    }

    if (focusFirst.current) {
      focusFirst.current = false;
      panel.current?.querySelector<HTMLElement>(menuControls)?.focus();
    }

    const close = () => setActiveMenu(current => current === id ? null : current);
    const dismissOutside = (event: Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) close();
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("focusin", dismissOutside);
    document.addEventListener("keydown", dismissOnEscape, true);
    window.addEventListener("blur", close);
    return () => {
      window.clearTimeout(closeTimer.current);
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("focusin", dismissOutside);
      document.removeEventListener("keydown", dismissOnEscape, true);
      window.removeEventListener("blur", close);
    };
  }, [id, open, setActiveMenu]);

  return <div
    ref={root}
    className={`nav-menu ${className}`}
    onPointerEnter={event => {
      if (event.pointerType === "mouse") window.clearTimeout(closeTimer.current);
    }}
    onPointerLeave={event => {
      if (!open || event.pointerType !== "mouse") return;
      window.clearTimeout(closeTimer.current);
      closeTimer.current = window.setTimeout(() => {
        setActiveMenu(current => current === id ? null : current);
      }, CLOSE_DELAY_MS);
    }}
  >
    <button
      ref={trigger}
      id={`${id}-trigger`}
      type="button"
      className="nav-menu__trigger"
      aria-controls={`${id}-panel`}
      aria-expanded={open}
      onPointerEnter={event => {
        if (event.pointerType !== "mouse" || !activeMenu || open) return;
        switchedByMouse.current = true;
        setActiveMenu(id);
      }}
      onClick={event => {
        const keepOpen = switchedByMouse.current && event.detail > 0;
        switchedByMouse.current = false;
        setActiveMenu(open && !keepOpen ? null : id);
      }}
      onKeyDown={event => {
        if (event.key !== "ArrowDown") return;
        event.preventDefault();
        event.stopPropagation();
        if (open) panel.current?.querySelector<HTMLElement>(menuControls)?.focus();
        else {
          focusFirst.current = true;
          setActiveMenu(id);
        }
      }}
    >
      {label}<span className="nav-menu__caret" aria-hidden="true"/>
    </button>
    <div
      ref={panel}
      id={`${id}-panel`}
      className="nav-menu__panel"
      role="group"
      aria-labelledby={`${id}-trigger`}
      hidden={!open}
      onClickCapture={event => {
        if (!(event.target instanceof Element) || !event.target.closest("button:not(:disabled)")) return;
        setActiveMenu(current => current === id ? null : current);
        trigger.current?.focus({ preventScroll: true });
      }}
      onKeyDown={event => {
        if (event.key.startsWith("Arrow") || event.key === "Delete" || event.key === "Backspace") event.stopPropagation();
      }}
    >
      <div className="nav-menu__surface">{children}</div>
    </div>
  </div>;
}
