<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

class Permission extends Model
{
    protected $fillable = ['key', 'menu', 'action'];

    public function roles(): BelongsToMany
    {
        return $this->belongsToMany(Role::class);
    }

    /** Every permission key defined in config/permissions.php, e.g. ["dashboard.view", "users.view", ...]. */
    public static function catalogKeys(): array
    {
        $keys = [];
        foreach (config('permissions.menus') as $menu => $definition) {
            foreach ($definition['actions'] as $action) {
                $keys[] = "{$menu}.{$action}";
            }
        }

        return $keys;
    }

    /** Makes the permissions table match the catalog: adds new keys, removes ones no longer defined. */
    public static function syncCatalog(): void
    {
        $keys = static::catalogKeys();

        foreach ($keys as $key) {
            [$menu, $action] = explode('.', $key, 2);
            static::query()->updateOrCreate(['key' => $key], ['menu' => $menu, 'action' => $action]);
        }

        static::query()->whereNotIn('key', $keys)->delete();
    }
}
