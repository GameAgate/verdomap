import React from 'react';
import { useI18n } from '../i18n/LanguageContext';
import { UserRoleGroup } from '../utils/auth';

interface RoleGroupBadgeProps {
  roleGroup?: UserRoleGroup | null;
  isMapCreator?: boolean;
  compact?: boolean;
}

const GROUP_STYLES: Record<Exclude<UserRoleGroup, ''> | 'creator', string> = {
  creator:
    'bg-violet-100 text-violet-800 border-violet-300 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-700',
  server_owner:
    'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700',
  server_admin:
    'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-700',
  level1_chief:
    'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-700',
  level2_chief:
    'bg-teal-100 text-teal-800 border-teal-300 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-700',
};

export const RoleGroupBadge: React.FC<RoleGroupBadgeProps> = ({
  roleGroup,
  isMapCreator = false,
  compact = false,
}) => {
  const { t } = useI18n();

  if (isMapCreator) {
    return (
      <span
        className={`inline-flex items-center rounded-md border font-semibold whitespace-nowrap shrink-0 ${
          compact ? 'px-1.5 py-0 text-[10px] leading-4' : 'px-1.5 py-0.5 text-[10px] leading-none'
        } ${GROUP_STYLES.creator}`}
      >
        {t('roleGroupCreator')}
      </span>
    );
  }

  if (!roleGroup) return null;

  const label =
    roleGroup === 'level1_chief'
      ? t('roleGroupLevel1')
      : roleGroup === 'level2_chief'
      ? t('roleGroupLevel2')
      : roleGroup === 'server_owner'
      ? t('roleGroupOwner')
      : t('roleGroupServerAdmin');

  return (
    <span
      className={`inline-flex items-center rounded-md border font-semibold whitespace-nowrap shrink-0 ${
        compact ? 'px-1.5 py-0 text-[10px] leading-4' : 'px-1.5 py-0.5 text-[10px] leading-none'
      } ${GROUP_STYLES[roleGroup]}`}
    >
      {label}
    </span>
  );
};
