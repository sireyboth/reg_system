<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A setting an admin changes from the screens, stored by key. A missing row means the default. */
class AppSetting extends Model
{
    protected $primaryKey = 'key';

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = ['key', 'value', 'updated_by'];

    public static function get(string $key, ?string $default = null): ?string
    {
        return static::query()->whereKey($key)->value('value') ?? $default;
    }

    public static function put(string $key, ?string $value, ?int $userId = null): self
    {
        return static::updateOrCreate(['key' => $key], ['value' => $value, 'updated_by' => $userId]);
    }
}
