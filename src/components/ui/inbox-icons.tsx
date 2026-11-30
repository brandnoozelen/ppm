// Icons of the inbox tabs and row actions (feedback 2026-11-30), same look as ./icons.tsx. A module
// of their own: only the inbox imports them, so they stay out of every other page's JS.
import { Activity, AlarmClock, CheckCheck, Clock, Inbox, Mail, MailOpen, Undo2 } from "lucide-react";
import { icon } from "./icons";

export const TabPrimaryIcon = icon(Inbox, "TabPrimaryIcon");
export const TabOtherIcon = icon(Activity, "TabOtherIcon");
export const TabLaterIcon = icon(Clock, "TabLaterIcon");
export const TabClearedIcon = icon(CheckCheck, "TabClearedIcon");
export const UnreadIcon = icon(Mail, "UnreadIcon");
export const ReadIcon = icon(MailOpen, "ReadIcon");
export const RemindIcon = icon(AlarmClock, "RemindIcon");
export const RestoreIcon = icon(Undo2, "RestoreIcon");
