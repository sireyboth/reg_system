<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    /**
     * For tests about numbering and the one-time rule, which use bare records: every document counts as available,
     * so the degree / payment / គល់បញ្ជី rule (LetterEligibilityTest covers it for real) does not get in the way.
     */
    protected function allowEveryDocument(): void
    {
        $this->partialMock(\App\Services\Certificates\CertificateRecordData::class, fn ($mock) => $mock->shouldReceive('evaluate')->andReturn(['missing' => [], 'paid_through' => 0, 'scored_through' => 0, 'documents' => [], 'summary' => ['semesters' => [], 'cumulative' => []]]));
    }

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
