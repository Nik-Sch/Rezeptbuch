import { createContext, ReactNode, useContext } from 'react';
import { createPortal } from 'react-dom';

export interface IShellSlots {
  header: HTMLElement | null;
  navbar: HTMLElement | null;
}

export const ShellSlotsContext = createContext<IShellSlots>({ header: null, navbar: null });

/** Page content for the mobile header, between the burger and the logo. */
export function ShellHeader({ children }: { children: ReactNode }) {
  const { header } = useContext(ShellSlotsContext);
  return header ? createPortal(children, header) : null;
}

/** Page content for the navbar, below the navigation links. */
export function ShellNavbar({ children }: { children: ReactNode }) {
  const { navbar } = useContext(ShellSlotsContext);
  return navbar ? createPortal(children, navbar) : null;
}
