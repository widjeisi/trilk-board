import { Fragment, Schema, Slice, type Mark, type Node } from "prosemirror-model";
import { AllSelection, EditorState, Selection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { baseKeymap, splitBlockKeepMarks, toggleMark } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import { history, redo, undo } from "prosemirror-history";
import type { BoardItem } from "@/lib/board";
import { appendRun, flagsOf, formatting, marks, partsIn, type Format, type Runs } from "@/lib/text-runs";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: {
      content: "text*", whitespace: "pre",
      parseDOM: [{ tag: "div" }, { tag: "p" }],
      toDOM: () => ["div", 0],
    },
    text: {},
  },
  marks: {
    bold: { parseDOM: [{ tag: "strong" }, { tag: "b" }], toDOM: () => ["strong", 0] },
    italic: { parseDOM: [{ tag: "em" }, { tag: "i" }], toDOM: () => ["em", 0] },
    underline: { parseDOM: [{ tag: "u" }], toDOM: () => ["u", 0] },
  },
});

const types = Object.keys(marks) as Format[];
function flagsOfMarks(active: readonly Mark[]) {
  return active.reduce((mask, mark) => mask | marks[mark.type.name as Format], 0);
}

function documentFor(item: BoardItem) {
  const text = item.text ?? "";
  const runs = item.runs ?? [[text.length, flagsOf(item)]];
  let offset = 0;
  const paragraphs = text.split("\n").map(line => {
    const end = offset + line.length;
    const parts = partsIn(text, runs, offset, line.endsWith("\r") ? end - 1 : end);
    offset = end + 1;
    return schema.node("paragraph", null, parts.map(part => schema.text(part.text,
      types.filter(key => part.flags & marks[key]).map(key => schema.marks[key].create()))));
  });
  return schema.node("doc", null, paragraphs);
}

// Store only plain text and mark boundaries. HTML never becomes board data.
function readDocument(doc: Node) {
  let text = "";
  const runs: Runs = [];
  doc.forEach((paragraph, _, index) => {
    if (index) {
      text += "\n";
      if (runs.length) runs[runs.length - 1][0] = text.length;
    }
    paragraph.forEach(node => {
      text += node.text!;
      appendRun(runs, text.length, flagsOfMarks(node.marks));
    });
  });
  return { text, ...formatting(runs) };
}

function activeMarks({ selection, storedMarks, doc }: EditorState) {
  if (selection.empty) return flagsOfMarks(storedMarks ?? selection.$from.marks());
  let flags: number | undefined;
  doc.nodesBetween(selection.from, selection.to, node => {
    if (node.isText) flags = (flags ?? 7) & flagsOfMarks(node.marks);
  });
  return flags ?? 0;
}

export function createTextEditor(
  mount: HTMLElement, initial: BoardItem, onInput: (patch: Partial<BoardItem>) => void, onMarks: (mask: number) => void,
) {
  const state = EditorState.create({
    doc: documentFor(initial),
    plugins: [
      history(),
      keymap({
        "Mod-z": undo, "Shift-Mod-z": redo, "Mod-y": redo,
        Enter: splitBlockKeepMarks, "Shift-Enter": splitBlockKeepMarks,
        // Right after focus, ProseMirror can mistake a native move to the start
        // for a browser focus reset and restore the entire selection.
        ArrowLeft(state, dispatch) {
          if (!(state.selection instanceof AllSelection)) return false;
          dispatch?.(state.tr.setSelection(Selection.atStart(state.doc)).scrollIntoView());
          return true;
        },
      }),
      keymap(baseKeymap),
    ],
  });
  const view: EditorView = new EditorView({ mount }, {
    state,
    dispatchTransaction(tr) {
      const next = view.state.apply(tr);
      view.updateState(next);
      if (tr.docChanged) onInput(readDocument(next.doc));
      onMarks(activeMarks(next));
    },
    // Keep the editor's own marks. External paste is plain text.
    handleDOMEvents: {
      paste(view, event) {
        if (event.clipboardData?.getData("text/html").includes("data-pm-slice")) return false;
        event.preventDefault();
        const text = event.clipboardData?.getData("text/plain");
        if (text) view.pasteText(text);
        return true;
      },
    },
    clipboardTextParser(text, context, _, view) {
      const active = view.state.storedMarks ?? context.marks();
      const blocks = text.split(/\r\n?|\n/).map(line =>
        schema.node("paragraph", null, line ? schema.text(line, active) : undefined));
      return Slice.maxOpen(Fragment.fromArray(blocks));
    },
  });
  view.focus();
  return {
    toggle(key: Format) {
      toggleMark(schema.marks[key], null, { removeWhenPresent: false, includeWhitespace: true })(view.state, view.dispatch);
      view.focus();
    },
    destroy: () => view.destroy(),
  };
}
