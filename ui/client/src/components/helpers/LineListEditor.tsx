import { ClipboardEvent, KeyboardEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { ActionIcon, Group, TextInput } from '@mantine/core';
import { IconGripVertical, IconPlus, IconX } from '@tabler/icons-react';
import { DragDropContext, Draggable, Droppable, DropResult } from '@hello-pangea/dnd';
import { useTranslation } from 'react-i18next';
import classes from './LineListEditor.module.css';

export interface ILine {
  id: string;
  text: string;
}

interface IProps<T extends ILine> {
  items: T[];
  onChange: (items: T[]) => void;
  /** a new item for a new line */
  create: (text: string) => T;
  addPlaceholder: string;
  renderPrefix?: (item: T) => ReactNode;
  /** text edits reach `onChange` on blur/Enter only, e.g. when every change is synced */
  commitOnBlur?: boolean;
  className?: string;
}

/** Lines ending in ':' are headings. */
export const isHeading = (text: string) => text.trim().endsWith(':');

const splitLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter((v) => v.length > 0);

/**
 * Always-editable lines: Enter splits at the cursor, Backspace on an empty line removes it,
 * a multi-line paste becomes several lines, the grip reorders.
 */
export function LineListEditor<T extends ILine>(props: IProps<T>) {
  const [t] = useTranslation();
  const { items, onChange, create } = props;
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const addInput = useRef<HTMLInputElement>(null);
  const [focus, setFocus] = useState<{ id: string; caret: number }>();
  const [newText, setNewText] = useState('');
  // uncommitted text per line id (commitOnBlur)
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const dropDraft = (id: string) =>
    setDrafts((d) => {
      const rest = { ...d };
      delete rest[id];
      return rest;
    });

  useEffect(() => {
    if (focus) {
      const input = focus.id === '' ? addInput.current : inputs.current.get(focus.id);
      input?.focus();
      input?.setSelectionRange(focus.caret, focus.caret);
      setFocus(undefined);
    }
  }, [focus, items]);

  const setText = (index: number, text: string) =>
    onChange(items.map((item, i) => (i === index ? { ...item, text } : item)));

  const edit = (index: number, text: string) => {
    if (props.commitOnBlur) {
      setDrafts((d) => ({ ...d, [items[index].id]: text }));
    } else {
      setText(index, text);
    }
  };

  const commit = (index: number) => {
    const item = items[index];
    const draft = drafts[item.id];
    if (typeof draft !== 'undefined') {
      dropDraft(item.id);
      if (draft !== item.text) {
        setText(index, draft);
      }
    }
  };

  const remove = (index: number) => {
    dropDraft(items[index].id);
    onChange(items.filter((_, i) => i !== index));
  };

  const insertAfter = (index: number, current: string, lines: string[]) => {
    dropDraft(items[index].id);
    const created = lines.map(create);
    const next = items.slice();
    next.splice(index, 1, { ...items[index], text: current }, ...created);
    onChange(next);
    return created;
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const caret = input.selectionStart ?? input.value.length;
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      const value = input.value;
      const [created] = insertAfter(index, value.slice(0, caret), [value.slice(caret)]);
      setFocus({ id: created.id, caret: 0 });
    } else if (event.key === 'Backspace' && input.value === '') {
      event.preventDefault();
      remove(index);
      const previous = items[index - 1];
      setFocus(previous ? { id: previous.id, caret: previous.text.length } : { id: '', caret: 0 });
    }
  };

  const handlePaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    const lines = splitLines(event.clipboardData.getData('text'));
    if (lines.length < 2) {
      return;
    }
    event.preventDefault();
    const input = event.currentTarget;
    const value = input.value;
    const start = input.selectionStart ?? value.length;
    const end = input.selectionEnd ?? value.length;
    const [first, ...rest] = lines;
    const created = insertAfter(index, value.slice(0, start) + first, [
      ...rest.slice(0, -1),
      rest[rest.length - 1] + value.slice(end),
    ]);
    const last = created[created.length - 1];
    setFocus({ id: last.id, caret: rest[rest.length - 1].length });
  };

  const add = (lines: string[]) => {
    if (lines.length > 0) {
      onChange([...items, ...lines.map(create)]);
    }
    setNewText('');
  };

  const onDragEnd = (result: DropResult) => {
    if (result.destination) {
      const next = items.slice();
      const [moved] = next.splice(result.source.index, 1);
      next.splice(result.destination.index, 0, moved);
      onChange(next);
    }
  };

  return (
    <div className={props.className}>
      <DragDropContext onDragEnd={onDragEnd}>
        <Droppable droppableId="lines">
          {(provided) => (
            <div ref={provided.innerRef} {...provided.droppableProps}>
              {items.map((item, index) => (
                <Draggable key={item.id} draggableId={item.id} index={index}>
                  {(dragProvided, snapshot) => (
                    <Group
                      ref={dragProvided.innerRef}
                      {...dragProvided.draggableProps}
                      className={classes.line}
                      data-dragging={snapshot.isDragging || undefined}
                      gap={4}
                      wrap="nowrap"
                    >
                      <ActionIcon
                        component="div"
                        variant="transparent"
                        color="gray"
                        size="lg"
                        className={classes.handle}
                        aria-label={t('reorderLine')}
                        {...dragProvided.dragHandleProps}
                      >
                        <IconGripVertical size={18} />
                      </ActionIcon>
                      {props.renderPrefix?.(item)}
                      <TextInput
                        className={classes.input}
                        classNames={{
                          input: `${classes.field} ${isHeading(item.text) ? classes.heading : ''}`,
                        }}
                        ref={(el) => {
                          if (el) {
                            inputs.current.set(item.id, el);
                          } else {
                            inputs.current.delete(item.id);
                          }
                        }}
                        value={drafts[item.id] ?? item.text}
                        enterKeyHint="next"
                        onChange={(event) => edit(index, event.currentTarget.value)}
                        onBlur={() => commit(index)}
                        onKeyDown={(event) => handleKeyDown(index, event)}
                        onPaste={(event) => handlePaste(index, event)}
                      />
                      <ActionIcon
                        variant="subtle"
                        color="gray"
                        size="lg"
                        aria-label={t('removeLine')}
                        onClick={() => remove(index)}
                      >
                        <IconX size={18} />
                      </ActionIcon>
                    </Group>
                  )}
                </Draggable>
              ))}
              {provided.placeholder}
            </div>
          )}
        </Droppable>
      </DragDropContext>
      <Group gap={4} wrap="nowrap" className={classes.line}>
        <div className={classes.addIcon}>
          <IconPlus size={18} />
        </div>
        <TextInput
          className={`${classes.input} line-add`}
          classNames={{ input: classes.field }}
          ref={addInput}
          value={newText}
          placeholder={props.addPlaceholder}
          enterKeyHint="enter"
          onChange={(event) => setNewText(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              add(splitLines(newText));
            }
          }}
          onBlur={() => add(splitLines(newText))}
          onPaste={(event) => {
            const lines = splitLines(event.clipboardData.getData('text'));
            if (lines.length > 1) {
              event.preventDefault();
              add([...splitLines(newText), ...lines]);
            }
          }}
        />
        {/* keeps the add row aligned with the remove buttons */}
        <div className={classes.addIcon} />
      </Group>
    </div>
  );
}
