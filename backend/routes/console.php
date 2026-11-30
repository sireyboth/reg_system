<?php

use App\Models\Permission;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('permissions:sync', function () {
    Permission::syncCatalog();
    $this->info('Permissions synced: '.Permission::count().' keys from config/permissions.php.');
})->purpose('Create/remove permission rows to match config/permissions.php');
