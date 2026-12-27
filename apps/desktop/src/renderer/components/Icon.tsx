import React from 'react';
import type { ProviderType } from '@gitpulse/core';

export type IconName =
  | 'archive'
  | 'bell'
  | 'brand-azure'
  | 'brand-bitbucket'
  | 'brand-bitbucket-filled'
  | 'brand-git'
  | 'brand-github'
  | 'brand-github-copilot'
  | 'brand-github-filled'
  | 'brand-gitlab'
  | 'check'
  | 'chevron-down'
  | 'chevron-right'
  | 'chevron-up'
  | 'circle-check'
  | 'circle-x'
  | 'clock'
  | 'cloud'
  | 'copy'
  | 'download'
  | 'external-link'
  | 'file'
  | 'folder-open'
  | 'git-branch'
  | 'git-branch-check'
  | 'git-branch-deleted'
  | 'git-cherry-pick'
  | 'git-commit'
  | 'git-compare'
  | 'git-fork'
  | 'git-merge'
  | 'git-pull-request'
  | 'git-pull-request-closed'
  | 'git-pull-request-conflict'
  | 'git-pull-request-draft'
  | 'key'
  | 'layout-sidebar'
  | 'layout-sidebar-right'
  | 'message'
  | 'minus'
  | 'moon'
  | 'plus'
  | 'refresh'
  | 'search'
  | 'settings'
  | 'shield-check'
  | 'sun'
  | 'tag'
  | 'trash'
  | 'upload'
  | 'user-plus'
  | 'x';

export interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
}

/**
 * Renders a Tabler Webfont glyph (`ti ti-<name>`).
 * Used across Desktop so UI, Git, and Git-host brand icons share one consistent icon font.
 */
export const Icon: React.FC<IconProps> = ({ name, size = 14, className = '', style, title }) => (
  <i
    className={`ti ti-${name}${className ? ` ${className}` : ''}`}
    style={{ fontSize: size, ...style }}
    aria-hidden="true"
    title={title}
  />
);

export type GitHostKind = ProviderType | 'bitbucket' | 'azure' | 'git';

const PROVIDER_ICON_MAP: Record<GitHostKind, IconName> = {
  github: 'brand-github',
  gitlab: 'brand-gitlab',
  bitbucket: 'brand-bitbucket',
  azure: 'brand-azure',
  git: 'brand-git',
};

export interface ProviderIconProps {
  provider?: GitHostKind | null;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
}

/**
 * Renders the brand icon for a Git host / provider (GitHub, GitLab, Bitbucket, Azure, or generic Git).
 */
export const ProviderIcon: React.FC<ProviderIconProps> = ({
  provider,
  size = 14,
  className,
  style,
  title,
}) => {
  const iconName = (provider && PROVIDER_ICON_MAP[provider]) || 'brand-git';
  return <Icon name={iconName} size={size} className={className} style={style} title={title} />;
};
