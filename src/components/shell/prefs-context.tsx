"use client";

import { createContext, useContext } from "react";

import type { ListColumn } from "@/components/tickets/list-columns";
import { EMPTY_LIST_LAYOUT, type ListLayout } from "@/lib/list-layout";
import { DEFAULT_TICKET_VIEW, PANEL_DEFAULT, SIDE_DEFAULT, type TicketView } from "@/lib/ticket-view";

export type LivePrefs = {
  confetti: boolean;
  setConfetti: (on: boolean) => void;
  /** List columns switched off by the person (saved in user_pref). */
  hiddenColumns: ListColumn[];
  setHiddenColumns: (columns: ListColumn[]) => void;
  /** Order and width of the list columns, field columns per space (saved in user_pref). */
  listLayout: ListLayout;
  setListLayout: (layout: ListLayout) => void;
  /** How tickets open and how wide the docked panel is (saved in user_pref). */
  ticketView: TicketView;
  setTicketView: (view: TicketView) => void;
  ticketPanelWidth: number;
  setTicketPanelWidth: (px: number) => void;
  /** Right column of the big task window (saved in user_pref). */
  ticketSideWidth: number;
  setTicketSideWidth: (px: number) => void;
};

const PrefsContext = createContext<LivePrefs>({
  confetti: false,
  setConfetti: () => {},
  hiddenColumns: [],
  setHiddenColumns: () => {},
  listLayout: EMPTY_LIST_LAYOUT,
  setListLayout: () => {},
  ticketView: DEFAULT_TICKET_VIEW,
  setTicketView: () => {},
  ticketPanelWidth: PANEL_DEFAULT,
  setTicketPanelWidth: () => {},
  ticketSideWidth: SIDE_DEFAULT,
  setTicketSideWidth: () => {},
});
export const PrefsProvider = PrefsContext.Provider;
export const usePrefs = () => useContext(PrefsContext);
