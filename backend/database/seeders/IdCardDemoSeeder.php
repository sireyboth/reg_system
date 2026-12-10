<?php

namespace Database\Seeders;

use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Services\Students\StudentPhotos;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Made-up students with Khmer names and drawn portrait photos, for designing and test-printing
 * ID cards. Local development only. Student IDs are ST2600xx so they are easy to search for.
 * Safe to run again: it updates the same students and replaces their photos.
 *
 * Run with: php artisan db:seed --class=IdCardDemoSeeder
 */
class IdCardDemoSeeder extends Seeder
{
    /** [student_code, name_en, name_kh, gender, major name, shift name, date of birth] */
    private const STUDENTS = [
        ['ST260001', 'Sok Dara', 'សុខ ដារា', 'M', 'Computer Science', 'Morning', '2005-03-14'],
        ['ST260002', 'Chan Sreyneang', 'ចាន់ ស្រីនាង', 'F', 'Accounting', 'Afternoon', '2004-11-02'],
        ['ST260003', 'Kim Sovannarith', 'គឹម សុវណ្ណរិទ្ធ', 'M', 'Computer Networking and Cybersecurity', 'Evening', '2003-07-21'],
        ['ST260004', 'Heng Sreypov', 'ហេង ស្រីពៅ', 'F', 'Marketing', 'Morning', '2005-01-30'],
        ['ST260005', 'Lim Vannak', 'លឹម វណ្ណៈ', 'M', 'Law', 'Weekend', '2002-09-09'],
        ['ST260006', 'Chea Sophea', 'ជា សុភា', 'F', 'Hotel Tourism Management', 'Afternoon', '2004-05-17'],
        ['ST260007', 'Ouk Rithy', 'អ៊ុក រិទ្ធី', 'M', 'Architecture', 'Morning', '2005-12-01'],
        ['ST260008', 'Seng Bopha', 'សេង បុប្ផា', 'F', 'Design and Creative Arts', 'Evening', '2003-04-25'],
        ['ST260009', 'Pich Monyroth', 'ពេជ្រ មុន្នីរ័ត្ន', 'M', 'Banking and Finance', 'Morning', '2004-08-12'],
        ['ST260010', 'Touch Sreyleak', 'ទូច ស្រីលក្ខណ៍', 'F', 'International Relations', 'Weekend', '2001-02-18'],
        ['ST260011', 'Ly Panha', 'លី បញ្ញា', 'M', 'Digital Innovation Management', 'Afternoon', '2005-06-06'],
        // Long name and long major, to check the card's two-line limits.
        ['ST260012', 'Nguon Chanmonyneath Sovannreaksmey', 'ងួន ចាន់មុន្នីនាថ សុវណ្ណរស្មី', 'F', 'Teaching English to Speakers of Other Languages', 'Morning', '2004-10-10'],
    ];

    public function run(): void
    {
        foreach (self::STUDENTS as $i => [$code, $nameEn, $nameKh, $gender, $majorName, $shiftName, $dob]) {
            $student = Student::withoutGlobalScopes()->withTrashed()->where('student_code', $code)->first()
                ?? Student::factory()->make(['student_code' => $code]);

            $student->fill([
                'name_en' => $nameEn,
                'name_kh' => $nameKh,
                'gender' => $gender,
                'date_of_birth' => $dob,
                'major_id' => Major::where('name_en', $majorName)->value('id') ?? $student->major_id,
                'shift_id' => Shift::where('name_en', $shiftName)->value('id') ?? $student->shift_id,
                'nationality' => 'Cambodian',
                'status' => 'active',
            ]);
            $student->deleted_at = null;
            $student->save();

            $this->replacePhoto($student, $this->drawPortrait($gender === 'F', $i));
        }

        $this->command?->info('ID card demo students ready: search "ST2600" on the ID Cards page.');
    }

    private function replacePhoto(Student $student, string $jpeg): void
    {
        if ($student->photo_path) {
            Storage::disk(StudentPhotos::DISK)->delete($student->photo_path);
        }
        $path = 'student-photos/'.Str::random(40).'.jpg';
        Storage::disk(StudentPhotos::DISK)->put($path, $jpeg);
        $student->forceFill(['photo_path' => $path, 'photo_uploaded_at' => now()])->save();
    }

    /**
     * A simple drawn head-and-shoulders portrait (25:31, like the card's photo box): plain backdrop,
     * school uniform, skin and hair in a few tones. Drawn at 2x and scaled down to smooth the edges.
     */
    private function drawPortrait(bool $female, int $seed): string
    {
        [$w, $h] = [1000, 1240];
        $img = imagecreatetruecolor($w, $h);
        $c = fn (string $hex) => imagecolorallocate($img, ...sscanf($hex, '#%02x%02x%02x'));

        $backdrops = ['#dbe7f5', '#e3eef7', '#d6e4f0', '#e8edf5'];
        $skins = ['#e9b98f', '#d9a271', '#c98e5e', '#f0c8a0', '#b97d4f'];
        $hairs = ['#1b1512', '#2a1d16', '#120e0c', '#3a2618'];

        $bg = $backdrops[$seed % 4];
        $skin = $c($skins[$seed % 5]);
        $skinShade = $c($this->darken($skins[$seed % 5], 0.86));
        $hair = $c($hairs[$seed % 4]);
        $white = $c('#fbfbfb');
        $shirtShade = $c('#dfe3ea');
        $navy = $c('#0b2a5b');

        // Backdrop: soft vertical gradient.
        [$r1, $g1, $b1] = sscanf($bg, '#%02x%02x%02x');
        for ($y = 0; $y < $h; $y++) {
            $t = $y / $h * 0.12;
            imageline($img, 0, $y, $w, $y, imagecolorallocate($img, (int) ($r1 * (1 - $t)), (int) ($g1 * (1 - $t)), (int) ($b1 * (1 - $t))));
        }

        $cx = $w / 2;

        // Long hair behind the shoulders.
        if ($female) {
            imagefilledellipse($img, $cx, 560, 520, 640, $hair);
            imagefilledrectangle($img, $cx - 260, 560, $cx + 260, 980, $hair);
        }

        // Shoulders: white uniform shirt.
        imagefilledellipse($img, $cx, 1240, 980, 640, $white);
        imagefilledrectangle($img, 0, 1100, $w, $h, $white);
        imagefilledellipse($img, $cx - 330, 1120, 240, 300, $shirtShade);
        imagefilledellipse($img, $cx + 330, 1120, 240, 300, $shirtShade);
        imagefilledellipse($img, $cx, 1240, 860, 600, $white);

        // Neck.
        imagefilledrectangle($img, $cx - 75, 660, $cx + 75, 900, $skinShade);
        imagefilledellipse($img, $cx, 900, 150, 90, $skinShade);

        // Collar (V) and tie or bow.
        imagefilledpolygon($img, [$cx - 150, 880, $cx, 1010, $cx - 40, 1060, $cx - 190, 920], $shirtShade);
        imagefilledpolygon($img, [$cx + 150, 880, $cx, 1010, $cx + 40, 1060, $cx + 190, 920], $shirtShade);
        if ($female) {
            imagefilledpolygon($img, [$cx, 1000, $cx - 70, 960, $cx - 70, 1040], $navy);
            imagefilledpolygon($img, [$cx, 1000, $cx + 70, 960, $cx + 70, 1040], $navy);
            imagefilledellipse($img, $cx, 1000, 36, 36, $navy);
        } else {
            imagefilledpolygon($img, [$cx - 30, 975, $cx + 30, 975, $cx + 20, 1010, $cx - 20, 1010], $navy);
            imagefilledpolygon($img, [$cx - 20, 1010, $cx + 20, 1010, $cx + 42, 1240, $cx, 1240, $cx - 42, 1240], $navy);
        }

        // Ears and face.
        imagefilledellipse($img, $cx - 175, 520, 70, 110, $skinShade);
        imagefilledellipse($img, $cx + 175, 520, 70, 110, $skinShade);
        imagefilledellipse($img, $cx, 500, 360, 450, $skin);

        // Hair on top.
        if ($female) {
            imagefilledarc($img, $cx, 450, 420, 400, 180, 360, $hair, IMG_ARC_PIE);
            imagefilledellipse($img, $cx - 150, 520, 110, 340, $hair);
            imagefilledellipse($img, $cx + 150, 520, 110, 340, $hair);
            imagefilledpolygon($img, [$cx - 200, 420, $cx + 60, 330, $cx + 200, 420, $cx + 40, 380], $hair);
        } else {
            imagefilledarc($img, $cx, 420, 400, 340, 180, 360, $hair, IMG_ARC_PIE);
            imagefilledrectangle($img, $cx - 200, 400, $cx - 168, 480, $hair);
            imagefilledrectangle($img, $cx + 168, 400, $cx + 200, 480, $hair);
            imagefilledpolygon($img, [$cx - 200, 420, $cx + 200, 420, $cx + 120, 370, $cx - 160, 360], $hair);
        }

        // Simple features.
        $feature = $c('#2b211c');
        imagefilledellipse($img, $cx - 70, 510, 34, 24, $feature);
        imagefilledellipse($img, $cx + 70, 510, 34, 24, $feature);
        imagesetthickness($img, 8);
        imageline($img, $cx - 100, 465, $cx - 40, 460, $hair);
        imageline($img, $cx + 40, 460, $cx + 100, 465, $hair);
        imagearc($img, $cx, 600, 90, 40, 20, 160, $c('#9c5a48'));
        imagesetthickness($img, 5);
        imagearc($img, $cx, 560, 40, 30, 20, 160, $skinShade);

        // Scale down for smooth edges.
        $out = imagecreatetruecolor($w / 2, $h / 2);
        imagecopyresampled($out, $img, 0, 0, 0, 0, $w / 2, $h / 2, $w, $h);
        ob_start();
        imagejpeg($out, null, 88);

        return ob_get_clean();
    }

    private function darken(string $hex, float $f): string
    {
        [$r, $g, $b] = sscanf($hex, '#%02x%02x%02x');

        return sprintf('#%02x%02x%02x', (int) ($r * $f), (int) ($g * $f), (int) ($b * $f));
    }
}
