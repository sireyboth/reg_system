<?php

namespace App\Models\Scopes;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Scope;

/**
 * Limits a model with a campus_id column to the signed-in user's campuses. A user with no campuses
 * ticked (and any code running without a signed-in user, such as the console or the public photo page)
 * is not limited. Records without a campus are hidden from limited users.
 */
class CampusScope implements Scope
{
    public function apply(Builder $builder, Model $model): void
    {
        $ids = request()->user()?->campusIds();

        if ($ids !== null) {
            $builder->whereIn($model->qualifyColumn('campus_id'), $ids);
        }
    }
}
