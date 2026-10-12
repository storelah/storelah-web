import * as migration_20261004_192147_initial from './20261004_192147_initial';
import * as migration_20261005_195112_ai_models_unit from './20261005_195112_ai_models_unit';
import * as migration_20261006_035722_ai_models_build_enabled from './20261006_035722_ai_models_build_enabled';
import * as migration_20261010_182903_positions from './20261010_182903_positions';
import * as migration_20261012_100311_waitlist from './20261012_100311_waitlist';
import * as migration_20261012_141553_waitlist_unsubscribe from './20261012_141553_waitlist_unsubscribe';

export const migrations = [
  {
    up: migration_20261004_192147_initial.up,
    down: migration_20261004_192147_initial.down,
    name: '20261004_192147_initial',
  },
  {
    up: migration_20261005_195112_ai_models_unit.up,
    down: migration_20261005_195112_ai_models_unit.down,
    name: '20261005_195112_ai_models_unit',
  },
  {
    up: migration_20261006_035722_ai_models_build_enabled.up,
    down: migration_20261006_035722_ai_models_build_enabled.down,
    name: '20261006_035722_ai_models_build_enabled',
  },
  {
    up: migration_20261010_182903_positions.up,
    down: migration_20261010_182903_positions.down,
    name: '20261010_182903_positions',
  },
  {
    up: migration_20261012_100311_waitlist.up,
    down: migration_20261012_100311_waitlist.down,
    name: '20261012_100311_waitlist',
  },
  {
    up: migration_20261012_141553_waitlist_unsubscribe.up,
    down: migration_20261012_141553_waitlist_unsubscribe.down,
    name: '20261012_141553_waitlist_unsubscribe'
  },
];
