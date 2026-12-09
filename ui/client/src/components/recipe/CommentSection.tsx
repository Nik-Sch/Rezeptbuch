import { useState } from 'react';
import {
  ActionIcon,
  Button,
  Divider,
  Group,
  Menu,
  Paper,
  Stack,
  Text,
  Textarea,
  Title,
  Tooltip,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconDotsVertical, IconPencil, IconTrash } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import 'dayjs/locale/de';
import relativeTime from 'dayjs/plugin/relativeTime';
import recipesHandler, { IComment } from '../../util/Network';
import i18n from '../../util/i18n';
import { notify } from '../../util/notify';
import { useOnline } from '../helpers/CustomHooks';

dayjs.extend(relativeTime);

const fromNow = (date: string | Date) => dayjs(date).locale(i18n.language).fromNow();

function Comment(props: { comment: IComment; username: string }) {
  const [t] = useTranslation();
  const online = useOnline();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const { comment } = props;

  const confirmDelete = () =>
    modals.openConfirmModal({
      title: t('confirmDeleteTitle'),
      children: <Text size="sm">{t('confirmDelete')}</Text>,
      labels: { confirm: t('deleteComment'), cancel: t('cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () =>
        void recipesHandler
          .deleteComment(comment)
          .then((ok) =>
            notify(
              ok
                ? { message: t('commentDeleted'), intent: 'success' }
                : { message: t('commentNotDeleted'), intent: 'warning' },
            ),
          ),
    });

  const save = async () => {
    if (text === comment.text) {
      notify({ message: t('commentNotModified') });
    } else if (await recipesHandler.updateComment({ ...comment, text })) {
      notify({ message: t('commentSaved'), intent: 'success' });
    } else {
      notify({ message: t('commentNotSaved'), intent: 'warning' });
    }
    setEditing(false);
  };

  return (
    <Paper className="comment" withBorder p="sm">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Group gap="xs" align="baseline">
          <Text fw={700}>{comment.user.user}</Text>
          <Text size="sm" c="dimmed" className="date">
            {fromNow(comment.date)}
            {comment.editedDate && ` · ${t('edited', { date: fromNow(comment.editedDate) })}`}
          </Text>
        </Group>
        {props.username === comment.user.user && !editing && (
          <Menu position="bottom-end">
            <Menu.Target>
              <ActionIcon
                className="more"
                variant="subtle"
                color="gray"
                aria-label={t('moreActions')}
                disabled={!online}
              >
                <IconDotsVertical size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown className="comment-menu">
              <Menu.Item
                leftSection={<IconPencil size={16} />}
                onClick={() => {
                  setText(comment.text);
                  setEditing(true);
                }}
              >
                {t('edit')}
              </Menu.Item>
              <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={confirmDelete}>
                {t('delete')}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        )}
      </Group>
      {editing ? (
        <Stack gap="xs" mt="xs">
          <Textarea
            autosize
            minRows={2}
            autoFocus
            value={text}
            placeholder={t('editComment')}
            onChange={(event) => setText(event.currentTarget.value)}
          />
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={() => setEditing(false)}>
              {t('cancel')}
            </Button>
            <Button disabled={!online} onClick={() => void save()}>
              {t('save')}
            </Button>
          </Group>
        </Stack>
      ) : (
        <Text mt={4} className="comment-text">
          {comment.text}
        </Text>
      )}
    </Paper>
  );
}

function NewComment(props: { recipeId: number }) {
  const [t] = useTranslation();
  const online = useOnline();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const active = focused || text.trim().length > 0;

  const add = async () => {
    if (await recipesHandler.addComment(text, props.recipeId)) {
      notify({ message: t('commentSaved'), intent: 'success' });
      setText('');
    } else {
      notify({ message: t('commentNotSaved'), intent: 'warning' });
    }
  };

  return (
    <Stack gap="xs" className="new-comment">
      <Textarea
        autosize
        minRows={active ? 2 : 1}
        value={text}
        placeholder={t('addComment')}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(event) => setText(event.currentTarget.value)}
      />
      {active && (
        <Group justify="flex-end" gap="xs">
          <Button
            variant="default"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setText('')}
          >
            {t('cancel')}
          </Button>
          <Tooltip label={t('tooltipOffline')} disabled={online}>
            <Button
              disabled={text.trim().length === 0 || !online}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void add()}
            >
              {t('comment')}
            </Button>
          </Tooltip>
        </Group>
      )}
    </Stack>
  );
}

interface IProps {
  comments: IComment[];
  username: string;
  recipeId: number;
  writeAccess: boolean;
}

export default function CommentSection(props: IProps) {
  const [t] = useTranslation();
  const count = props.comments.length;
  const sorted = props.comments.slice().sort((a, b) => -dayjs(a.date).diff(b.date));
  return (
    <Stack gap="sm" className="comment-section" mt="xl">
      <Divider />
      <Title order={3} className="comment-count">
        {count === 0 && props.writeAccess
          ? t('comments_0')
          : count === 1
            ? t('comments_1')
            : t('comments_plural', { count })}
      </Title>
      {props.writeAccess && <NewComment recipeId={props.recipeId} />}
      {sorted.map((c) => (
        <Comment comment={c} username={props.username} key={c.id} />
      ))}
    </Stack>
  );
}
