// Icons of the text formatting toolbar (Sprint 11d), same look as ./icons.tsx. A module of their own:
// only the lazily loaded toolbar imports them, so they stay out of every page's initial JS.
import { Bold, Code, Heading2, Italic, Link, List, ListOrdered, Strikethrough, Underline } from "lucide-react";
import { icon } from "./icons";

export const BoldIcon = icon(Bold, "BoldIcon");
export const ItalicIcon = icon(Italic, "ItalicIcon");
export const UnderlineIcon = icon(Underline, "UnderlineIcon");
export const StrikeIcon = icon(Strikethrough, "StrikeIcon");
export const CodeIcon = icon(Code, "CodeIcon");
export const HeadingIcon = icon(Heading2, "HeadingIcon");
export const BulletsIcon = icon(List, "BulletsIcon");
export const NumbersIcon = icon(ListOrdered, "NumbersIcon");
export const LinkIcon = icon(Link, "LinkIcon");
