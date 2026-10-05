import * as migration_20261004_192147_initial from './20261004_192147_initial';

export const migrations = [
  {
    up: migration_20261004_192147_initial.up,
    down: migration_20261004_192147_initial.down,
    name: '20261004_192147_initial'
  },
];
