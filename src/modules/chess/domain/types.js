export const ENTRY_TYPES = [
  { id: "item", label: "Item" },
  { id: "puzzle", label: "Puzzle" },
  { id: "line", label: "Line" },
  { id: "diagram", label: "Diagram" },
  { id: "game", label: "Game" },
  { id: "note", label: "Note" },
];

export const ENTRY_TYPE_IDS = ENTRY_TYPES.map((type) => type.id);

export function typeLabel(type) {
  return ENTRY_TYPES.find((entry) => entry.id === type)?.label || type;
}

export function isEntryType(type) {
  return ENTRY_TYPE_IDS.includes(type);
}
