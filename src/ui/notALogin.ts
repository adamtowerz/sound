/** For text fields: keeps the browser and password managers (1Password, LastPass, Bitwarden, Dashlane) from offering to fill them in. */
export const notALogin = {
  autoComplete: 'off',
  'data-1p-ignore': true,
  'data-lpignore': 'true',
  'data-bwignore': true,
  'data-form-type': 'other',
} as const;
