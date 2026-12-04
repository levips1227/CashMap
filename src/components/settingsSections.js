export const SETTINGS_GROUPS = [
  {
    title: 'Personal',
    sections: [
      { id: 'profile', label: 'Profile', description: 'Edit your personal and contact details.' },
      { id: 'preferences', label: 'Appearance & confirmations', description: 'Choose how CashMap looks and which routine actions ask for confirmation.' },
      { id: 'security', label: 'Password', description: 'Change the password for your CashMap account.' },
    ],
  },
  {
    title: 'Workspace',
    sections: [
      { id: 'households', label: 'Households', description: 'Manage your households, memberships, and invitations.' },
      { id: 'budget', label: 'Budget preferences', description: 'Choose a budgeting method and how the budget opens on this device.' },
      { id: 'categories', label: 'Categories', description: 'Add categories and manage how they appear in your budget.' },
    ],
  },
  {
    title: 'Administration',
    audience: 'admin',
    sections: [
      { id: 'defaults', label: 'App defaults', description: 'Set default balance warnings, account types, and category suggestions.' },
      { id: 'users', label: 'Users', description: 'Manage user accounts, app roles, and sign-in access.' },
      { id: 'admin-households', label: 'Household administration', description: 'Find households and manage ownership, access, and archived data.' },
    ],
  },
];

// The server remains responsible for access to settings data and mutations.
export function settingsGroupsFor(role) {
  const canSee = ({ audience }) => !audience || (audience === 'admin' && role === 'Admin');
  return SETTINGS_GROUPS.filter(canSee)
    .map((group) => ({ ...group, sections: group.sections.filter(canSee) }))
    .filter(({ sections }) => sections.length > 0);
}
