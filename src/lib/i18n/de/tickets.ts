import { MAX_EXTRA_ASSIGNEES } from "@/lib/limits";
export default {
  errors: {
    not_found: "Diese Aufgabe oder diesen Space gibt es nicht (mehr).",
    invalid_status: "Dieser Status gehört nicht zum Space.",
    invalid_assignee: "Diese Person ist kein aktives Mitglied.",
    invalid_label: "Dieses Tag gibt es in diesem Workspace nicht.",
    project_archived: "Der Space ist archiviert.",
    invalid_parent: "Die übergeordnete Aufgabe gibt es in diesem Space nicht.",
    invalid_list: "Diese Liste gibt es in diesem Space nicht.",
    merge_too_much: "Zusammen wären es zu viele Checklisten-Punkte, Dateien, Personen oder zu viel Beschreibung für eine Aufgabe.",
    same_space: "Die Aufgabe ist schon in diesem Space.",
    invalid_timing: "Dieser Stichtag geht nicht: Er muss eine andere Aufgabe im selben Space sein und darf nicht selbst an dieser Aufgabe hängen.",
    epic_no_parent: "Ein Epic kann keiner anderen Aufgabe untergeordnet werden.",
    subtask_needs_parent: "Eine Unteraufgabe braucht eine übergeordnete Story oder Aufgabe.",
    parent_must_be_epic: "Stories und Aufgaben lassen sich nur einem Epic unterordnen.",
    parent_must_be_story_or_task: "Unteraufgaben gehören unter eine Story oder Aufgabe.",
    epic_has_children: "Dieses Epic enthält noch Stories oder Aufgaben. Erst diese aus dem Epic lösen, dann den Typ ändern.",
    has_subtasks: "Diese Aufgabe hat Unteraufgaben und kann deshalb nur vom Typ Story oder Aufgabe sein.",
    checklist_needs_story_or_task: "Nur Stories und Aufgaben können Unteraufgaben haben.",
    start_after_due: "Der Start darf nicht nach der Fälligkeit liegen.",
    too_many_assignees: `Höchstens ${MAX_EXTRA_ASSIGNEES} weitere Personen pro Aufgabe.`,
  },
} as const;
