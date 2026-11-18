"use client";

import { createContext, useContext } from "react";

import type { ListColumn } from "@/components/tickets/list-columns";
import { DEFAULT_TICKET_VIEW, PANEL_DEFAULT, type TicketView } from "@/lib/ticket-view";

export type LivePrefs = {
  confetti: boolean;
  setConfetti: (on: boolean) => void;
  /** List columns switched off by the person (saved in user_pref). */
  hiddenColumns: ListColumn[];
  setHiddenColumns: (columns: ListColumn[]) => void;
  /** How tickets open and how wide the docked panel is (saved in user_pref). */
  ticketView: TicketView;
  setTicketView: (view: TicketView) => void;
  ticketPanelWidth: number;
  setTicketPanelWidth: (px: number) => void;
};

const PrefsContext = createContext<LivePrefs>({
  confetti: false,
  setConfetti: () => {},
  hiddenColumns: [],
  setHiddenColumns: () => {},
  ticketView: DEFAULT_TICKET_VIEW,
  setTicketView: () => {},
  ticketPanelWidth: PANEL_DEFAULT,
  setTicketPanelWidth: () => {},
});
export const PrefsProvider = PrefsContext.Provider;
export const usePrefs = () => useContext(PrefsContext);
