import type { ActionFunctionArgs, LoaderFunctionArgs } from '@remix-run/node';
import { Form, useNavigation } from '@remix-run/react';
import {
  typedjson,
  useTypedActionData,
  useTypedLoaderData,
} from 'remix-typedjson';
import Alert from '~/components/ui/Alert';
import { Button } from '~/components/ui/button';
import { Field } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { Section } from '~/components/ui/section';
import { postAdminAlert } from '~/libs/admin-alerts.server';
import type {
  SiteSettingDefinition,
  SiteSettingKey,
} from '~/models/siteSetting.server';
import {
  getSettings,
  isSiteSettingKey,
  LEAGUE_SETTING_KEYS,
  setSetting,
  settingValueError,
  sharedSettingKeys,
  SITE_SETTINGS,
} from '~/models/siteSetting.server';
import { authenticator, requireAdmin } from '~/services/auth.server';
import { isDiscordPostingOn } from '~/utils/discord-posting';
import type { RouteHandle } from '~/utils/route-handle';
import { timeAgo } from '~/utils/scheduler-health';

export const handle: RouteHandle = { title: 'Settings' };

type ActionData = {
  key: string;
  message: string;
  status: 'success' | 'error';
};

export const action = async ({ request }: ActionFunctionArgs) => {
  // The admin layout only requires an editor, and layout loaders do not guard
  // child actions, so this has to check for admin itself.
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: '/login',
  });
  requireAdmin(user);

  const formData = await request.formData();
  const key = formData.get('key');
  const value = formData.get('value');
  if (!isSiteSettingKey(key) || typeof value !== 'string') {
    throw new Response('Unknown setting', { status: 400 });
  }

  const setting = SITE_SETTINGS[key];
  const trimmed = value.trim();
  const valueError = settingValueError(key, trimmed);
  if (valueError) {
    return typedjson<ActionData>({
      key,
      message: valueError,
      status: 'error',
    });
  }

  switch (formData.get('_action')) {
    case 'save': {
      await setSetting(key, trimmed, user.id);
      return typedjson<ActionData>({
        key,
        message: trimmed
          ? `${setting.label} saved.`
          : `${setting.label} cleared.`,
        status: 'success',
      });
    }
    case 'test': {
      if (setting.kind !== 'channel') break;
      if (!trimmed) {
        return typedjson<ActionData>({
          key,
          message: 'Enter a channel ID to send a test message to.',
          status: 'error',
        });
      }
      // Tests what is in the box, saved or not, so a channel can be checked
      // before anything starts posting to it.
      try {
        const result = await postAdminAlert(
          `Test message from the FlexSpot FF admin settings page, sent by ${user.discordName}.`,
          trimmed,
        );
        if (result.status === 'skipped') {
          return typedjson<ActionData>({
            key,
            message: `No test message was sent. ${result.reason}.`,
            status: 'error',
          });
        }
      } catch (error) {
        console.error('Test message failed:', error);
        return typedjson<ActionData>({
          key,
          message:
            'Discord did not accept the message. Check the channel ID and that the bot can post there.',
          status: 'error',
        });
      }
      return typedjson<ActionData>({
        key,
        message: 'Test message sent.',
        status: 'success',
      });
    }
  }

  throw new Response('Unknown action', { status: 400 });
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: '/login',
  });
  requireAdmin(user);

  const saved = await getSettings();
  const now = new Date();

  const toField = (key: SiteSettingKey) => {
    const row = saved.find(setting => setting.key === key);
    const { label, description, kind } = SITE_SETTINGS[key];
    return {
      key,
      label,
      description,
      kind,
      value: row?.value ?? '',
      updated: row
        ? `Last changed ${timeAgo(row.updatedAt, now)}${
            row.updatedBy ? ` by ${row.updatedBy.discordName}` : ''
          }.`
        : null,
    };
  };

  return typedjson({
    discordPostingOn: isDiscordPostingOn(),
    channels: sharedSettingKeys('channels').map(toField),
    sideGames: sharedSettingKeys('sideGames').map(toField),
    leagues: LEAGUE_SETTING_KEYS.map(({ league, keys }) => ({
      league,
      settings: keys.map(toField),
    })),
    sleeper: sharedSettingKeys('sleeper').map(toField),
  });
};

type SettingField = SiteSettingDefinition & {
  key: SiteSettingKey;
  value: string;
  updated: string | null;
};

function SettingForm({ setting }: { setting: SettingField }) {
  const actionData = useTypedActionData<typeof action>();
  const navigation = useNavigation();

  return (
    <Form
      method='POST'
      className='grid max-w-md content-start gap-6'
      aria-label={setting.label}
    >
      {actionData?.key === setting.key && (
        <Alert message={actionData.message} status={actionData.status} />
      )}
      <input type='hidden' name='key' value={setting.key} />
      <Field
        label={setting.label}
        description={[setting.description, setting.updated]
          .filter(Boolean)
          .join(' ')}
      >
        <Input
          name='value'
          defaultValue={setting.value}
          inputMode='numeric'
          autoComplete='off'
        />
      </Field>
      <div className='flex flex-wrap gap-3'>
        <Button
          type='submit'
          name='_action'
          value='save'
          disabled={navigation.state !== 'idle'}
        >
          Save
        </Button>
        {setting.kind === 'channel' && (
          <Button
            type='submit'
            variant='secondary'
            name='_action'
            value='test'
            disabled={navigation.state !== 'idle'}
          >
            Send Test Message
          </Button>
        )}
      </div>
    </Form>
  );
}

export default function AdminSettingsPage() {
  const { discordPostingOn, channels, sideGames, leagues, sleeper } =
    useTypedLoaderData<typeof loader>();

  return (
    <>
      {!discordPostingOn && (
        <Alert
          message='Discord posting is off here, so no messages are sent and no roles are assigned. It only turns on in production, with DISCORD_POSTING=on.'
          status='warning'
          className='mb-6'
        />
      )}
      <Section title='Channels' className='mt-0'>
        <div className='grid gap-10'>
          {channels.map(setting => (
            <SettingForm key={setting.key} setting={setting} />
          ))}
        </div>
      </Section>
      <Section
        title='Side Game Channels'
        description="Each game's weekly writeup posts to its channel. A writeup cannot be posted while its channel is empty."
      >
        <div className='grid gap-x-6 gap-y-10 md:grid-cols-2'>
          {sideGames.map(setting => (
            <SettingForm key={setting.key} setting={setting} />
          ))}
        </div>
      </Section>
      <Section
        title='League Channels and Roles'
        description="Each league's weekly waiver report posts to its channel, and its members are given its role when draft groups are announced."
      >
        <div className='grid gap-10'>
          {leagues.map(({ league, settings }) => (
            <div key={league} className='grid gap-6 md:grid-cols-2'>
              {settings.map(setting => (
                <SettingForm key={setting.key} setting={setting} />
              ))}
            </div>
          ))}
        </div>
      </Section>
      <Section title='Sleeper'>
        {sleeper.map(setting => (
          <SettingForm key={setting.key} setting={setting} />
        ))}
      </Section>
    </>
  );
}
