import DiscordText from './DiscordText';
import { useSubmit, useNavigation } from '@remix-run/react';
import { useRef, useState } from 'react';
import Alert from '~/components/ui/Alert';
import type { SelectableMember } from '~/components/ui/MemberSelect';
import { MemberSearch } from '~/components/ui/MemberSelect';
import { Button } from '~/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '~/components/ui/dialog';
import { Field } from '~/components/ui/field';
import { Checkbox, Textarea } from '~/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '~/components/ui/popover';
import { Section } from '~/components/ui/section';
import type { Placeholder, PlaceholderState } from '~/libs/writeups/text';
import {
  fillPlaceholders,
  pingSummary,
  PLACEHOLDER_LABELS,
  placeholderUse,
  PLACEHOLDERS,
  withWeekTitle,
} from '~/libs/writeups/text';
import type { WriteupStage } from '~/models/writeup.server';

export type EmbedPreview = { title: string; description: string };

type Props = {
  text: string;
  /** The week's number, which the Preview puts above the text as Discord will. */
  week: number;
  includeBreakdown: boolean;
  /** Survivor has none to leave out. */
  hasBreakdown: boolean;
  /** Null for a placeholder the game does not have. */
  placeholders: Record<Placeholder, PlaceholderState | null>;
  members: (SelectableMember & { discordId: string })[];
  embeds: { withBreakdown: EmbedPreview[]; without: EmbedPreview[] };
  stage: WriteupStage;
  /** Who the messages sent before a post failed have pinged, by Discord ID. */
  alreadyPinged: string[];
  /** Why it can't be posted yet, or null when it can. */
  postBlocked: string | null;
  testBlocked: string | null;
};

/** Writes a writeup, shows how it will read, and posts it. */
export default function WriteupEditor({
  text: savedText,
  week,
  includeBreakdown: savedBreakdown,
  hasBreakdown,
  placeholders,
  members,
  embeds,
  stage,
  alreadyPinged,
  postBlocked,
  testBlocked,
}: Props) {
  // In Discord now, so saving updates it there.
  const isPosted = stage === 'posted';
  const submit = useSubmit();
  const busy = useNavigation().state !== 'idle';
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(savedText);
  const [includeBreakdown, setIncludeBreakdown] = useState(savedBreakdown);
  const [pickingMember, setPickingMember] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const { named, problems, unused } = placeholderUse(text, placeholders);

  const names = new Map(
    members.map(member => [member.discordId, member.discordName]),
  );
  for (const member of PLACEHOLDERS.flatMap(key => named[key] ?? [])) {
    if (member.discordId && !names.has(member.discordId)) {
      names.set(member.discordId, member.name);
    }
  }

  /** Types some text in where the cursor is, and carries on from after it. */
  const insert = (added: string) => {
    const field = textarea.current;
    const start = field?.selectionStart ?? text.length;
    const end = field?.selectionEnd ?? text.length;
    setText(text.slice(0, start) + added + text.slice(end));
    // Once the new text is in the field, or the cursor would jump to its end.
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + added.length, start + added.length);
    });
  };

  const send = (action: 'save' | 'post' | 'test' | 'skip') =>
    submit(
      {
        _action: action,
        text,
        includeBreakdown: includeBreakdown ? 'on' : 'off',
      },
      { method: 'post' },
    );

  return (
    <>
      <div className='grid gap-4'>
        <div className='flex flex-wrap gap-2'>
          <Popover open={pickingMember} onOpenChange={setPickingMember}>
            <PopoverTrigger asChild>
              <Button variant='secondary' size='sm'>
                Mention a Member
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className='w-72 p-0'
              // Focus goes to the text, where the mention was put.
              onCloseAutoFocus={event => event.preventDefault()}
            >
              <MemberSearch
                members={members}
                onSelect={id => {
                  const member = members.find(row => row.id === id);
                  setPickingMember(false);
                  if (member) insert(`<@${member.discordId}>`);
                }}
              />
            </PopoverContent>
          </Popover>
          {PLACEHOLDERS.filter(placeholder => placeholders[placeholder]).map(
            placeholder => (
              <Button
                key={placeholder}
                variant='secondary'
                size='sm'
                onClick={() => insert(`{${placeholder}}`)}
              >
                {PLACEHOLDER_LABELS[placeholder]}
              </Button>
            ),
          )}
        </div>
        <Field
          label='Writeup'
          description='Discord markdown and the server’s :emoji: both work.'
        >
          <Textarea
            ref={textarea}
            rows={14}
            value={text}
            onChange={event => setText(event.target.value)}
          />
        </Field>
        {hasBreakdown && (
          <label className='flex items-center gap-2'>
            <Checkbox
              checked={includeBreakdown}
              onChange={event => setIncludeBreakdown(event.target.checked)}
            />
            Include the Breakdown
          </label>
        )}

        {problems.map(problem => (
          <Alert key={problem} message={problem} status='warning' />
        ))}
        <div className='flex flex-wrap gap-3'>
          {!isPosted && (
            <Dialog open={confirming} onOpenChange={setConfirming}>
              <DialogTrigger asChild>
                <Button
                  disabled={
                    busy ||
                    postBlocked !== null ||
                    problems.length > 0 ||
                    !text.trim()
                  }
                >
                  {stage === 'gone'
                    ? 'Post Again'
                    : stage === 'partlyPosted'
                    ? 'Post the Rest'
                    : 'Post'}
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Post This Writeup?</DialogTitle>
                  <DialogDescription>
                    {pingSummary(text, named, {
                      names,
                      alreadyPinged,
                      isPartlyPosted: stage === 'partlyPosted',
                    })}
                  </DialogDescription>
                </DialogHeader>
                {unused.length > 0 && (
                  <p className='text-warning'>
                    The text does not use {unused.join(' or ')}.
                  </p>
                )}
                <DialogFooter>
                  <Button
                    variant='secondary'
                    onClick={() => setConfirming(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => {
                      setConfirming(false);
                      send('post');
                    }}
                  >
                    Post to Discord
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
          <Button
            variant={isPosted ? 'primary' : 'secondary'}
            disabled={
              busy || (isPosted && (problems.length > 0 || !text.trim()))
            }
            onClick={() => send('save')}
          >
            {isPosted ? 'Update Post' : 'Save Draft'}
          </Button>
          <Button
            variant='secondary'
            disabled={busy || testBlocked !== null}
            onClick={() => send('test')}
          >
            Send Test
          </Button>
          {(stage === 'draft' || stage === 'gone') && (
            <Button
              variant='ghost'
              disabled={busy}
              onClick={() => send('skip')}
            >
              Skip This Week
            </Button>
          )}
        </div>
        {[...new Set([!isPosted && postBlocked, testBlocked])].map(
          reason =>
            reason && (
              <p key={reason} className='text-sm text-muted-foreground'>
                {reason}
              </p>
            ),
        )}
      </div>

      <Section title='Preview' className='mt-10'>
        <div className='grid gap-4 bg-card p-4'>
          {text.trim() ? (
            <p className='whitespace-pre-wrap break-words'>
              <DiscordText
                text={fillPlaceholders(withWeekTitle(text, week), named)}
                names={names}
              />
            </p>
          ) : (
            <p className='text-muted-foreground'>Nothing written yet.</p>
          )}
          {(includeBreakdown ? embeds.withBreakdown : embeds.without).map(
            (embed, index) => (
              <div
                key={index}
                className='grid gap-2 border border-border bg-background p-4 text-sm'
              >
                <p className='font-bold'>{embed.title}</p>
                <p className='whitespace-pre-wrap break-words'>
                  <DiscordText text={embed.description} names={names} />
                </p>
              </div>
            ),
          )}
        </div>
      </Section>
    </>
  );
}
