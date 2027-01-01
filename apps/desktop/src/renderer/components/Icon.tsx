import React from 'react';
import type { ProviderType } from '@gitpulse/core';

export type IconName =
  | 'activity'
  | 'alert-triangle'
  | 'archive'
  | 'arrow-right'
  | 'ban'
  | 'bell'
  | 'bolt'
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
  | 'layers-linked'
  | 'layout-sidebar'
  | 'layout-sidebar-right'
  | 'loader-2'
  | 'message'
  | 'minus'
  | 'moon'
  | 'player-play'
  | 'plug-connected'
  | 'plug-connected-x'
  | 'plus'
  | 'refresh'
  | 'robot'
  | 'rocket'
  | 'rotate'
  | 'search'
  | 'server'
  | 'settings'
  | 'shield-check'
  | 'sun'
  | 'tag'
  | 'terminal-2'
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

/**
 * Inline vector mark for the gitpulse brand (Option 5: Merged Fork AM Pulse),
 * using theme CSS variables (--accent / --purple) so it adapts to all light & dark themes.
 */
export const GitPulseLogo: React.FC<{ size?: number; className?: string; style?: React.CSSProperties }> = ({
  size = 20,
  className,
  style,
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    width={size}
    height={size}
    className={className}
    style={{ display: 'inline-block', flexShrink: 0, ...style }}
    aria-hidden="true"
  >
    <rect
      x="1"
      y="1"
      width="22"
      height="22"
      rx="5.5"
      fill="var(--bg-canvas)"
      stroke="var(--border)"
      strokeWidth="1.2"
    />
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 8h2M7.5 8C9.8 8 9.8 12 11.2 12" stroke="var(--purple)" strokeWidth="1.6" />
      <path d="M3.5 16h2M7.5 16C9.8 16 9.8 12 11.2 12" stroke="var(--accent)" strokeWidth="1.6" />
      <path d="M13 12h1.1L15.7 6.5l1.6 11 1.4-6.8 0.9 1.3H20.8" stroke="var(--accent)" strokeWidth="1.6" />
      <circle cx="6.4" cy="8" r="1.25" fill="var(--bg-canvas)" stroke="var(--purple)" strokeWidth="1.3" />
      <circle cx="6.4" cy="16" r="1.25" fill="var(--bg-canvas)" stroke="var(--accent)" strokeWidth="1.3" />
      <circle cx="12" cy="12" r="1.4" fill="var(--bg-canvas)" stroke="var(--accent)" strokeWidth="1.3" />
      <circle cx="12" cy="12" r="0.6" fill="var(--accent)" stroke="none" />
    </g>
  </svg>
);
