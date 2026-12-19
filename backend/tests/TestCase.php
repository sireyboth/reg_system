<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    /** Every font name used in an .xlsx file, sorted and without duplicates. */
    protected function fontsInXlsx(string $path): array
    {
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($path) === true, 'The download is a valid .xlsx file.');
        $styles = (string) $zip->getFromName('xl/styles.xml');
        $zip->close();

        preg_match_all('/<font>.*?<\/font>|<font\b[^>]*>.*?<\/font>/s', $styles, $fonts);
        preg_match_all('/<name val="([^"]+)"/', implode('', $fonts[0]), $names);
        $names = array_values(array_unique($names[1]));
        sort($names);

        return $names;
    }
}
