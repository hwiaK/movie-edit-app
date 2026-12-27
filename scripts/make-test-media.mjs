// Makes the small test videos/sounds the test scripts use (all synthetic, needs ffmpeg; espeak-ng for speech).
// usage: node scripts/make-test-media.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const ff = (...a) => execFileSync(ffmpeg, ['-v', 'error', '-y', ...a], { stdio: 'inherit' });
for (const d of ['moa-test', 'look', 'ac', 'ac2', 'cmp', 'subs']) fs.mkdirSync('/tmp/' + d, { recursive: true });
const H264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac'];
const pic = (src, dur, out, hz = 440, size = '1280x720') => ff('-f', 'lavfi', '-i', `${src}=s=${size}:r=30:d=${dur}`, '-f', 'lavfi', '-i', `sine=f=${hz}:r=48000:d=${dur}`, '-shortest', ...H264, out);
const T = '/tmp/moa-test/';
pic('testsrc2', 6, T + 'clip1.mp4', 440);
pic('smptebars', 6, T + 'clip2.mp4', 660);
ff('-f', 'lavfi', '-i', 'testsrc=s=1000x800:d=1', '-frames:v', '1', T + 'photo.png');
ff('-f', 'lavfi', '-i', 'sine=f=330:r=44100:d=30', '-q:a', '4', T + 'music.mp3');
ff('-f', 'lavfi', '-i', 'testsrc=s=640x480:r=25:d=4', '-f', 'lavfi', '-i', 'sine=f=500:d=4', '-c:v', 'mpeg4', '-c:a', 'mp3', T + 'odd.avi');
// green screen with a red ball / box
ff('-f', 'lavfi', '-i', 'color=c=0x00b140:s=640x360:r=30:d=4', '-vf', 'drawbox=x=270:y=130:w=100:h=100:c=red:t=fill', ...H264, T + 'green.mp4');
ff('-f', 'lavfi', '-i', 'color=c=0x2a9d4a:s=640x360:r=30:d=4', '-vf', 'drawbox=x=270:y=130:w=100:h=100:c=red:t=fill', ...H264, T + 'green2.mp4');
// a hand-held looking pan over a photo
ff('-loop', '1', '-t', '4', '-r', '30', '-i', T + 'photo.png', '-vf', "crop=640:480:x='150+n*0.5+14*sin(n*1.7)':y='120+12*cos(n*2.3)'", ...H264, T + 'shaky.mp4');
// clicks at 128 BPM
ff('-f', 'lavfi', '-i', "aevalsrc='sin(2*PI*1000*t)*exp(-60*mod(t\\,0.46875))':d=16:s=44100", T + 'clicks.wav');
pic('testsrc', 60, '/tmp/look/long.mp4', 440, '640x360');
ff('-f', 'lavfi', '-i', 'color=c=yellow:s=640x360:r=30:d=3', '-f', 'lavfi', '-i', 'sine=f=880:d=3', '-shortest', '-vf', 'drawbox=x=320:y=0:w=320:h=360:c=blue:t=fill', ...H264, '/tmp/look/v.mp4');
ff('-f', 'lavfi', '-i', 'sine=f=600:r=48000:d=15', '/tmp/look/m.wav');
pic('testsrc', 90, '/tmp/ac/long.mp4', 440, '640x360');
pic('testsrc2', 6, '/tmp/cmp/c6.mp4', 440, '640x360');
ff('-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=10', '-f', 'lavfi', '-i', "aevalsrc='sin(2*PI*300*t)*0.5*(between(t,0,2)+between(t,3,4.5)+between(t,4.9,6)+between(t,6.15,8))':d=10:s=48000", ...H264, '/tmp/ac/talk.mp4');
// speech with pauses of 0.25-1.2 s: a camera video and a separate microphone recording of the same talk
const says = [['Hello everyone and welcome back', 1.8], ['today we look at the new guitar', 0.3], ['it has a very warm sound', 2], ['and it is easy to play', 0.25], ['let me show you how it works', 1.5], ['thank you for watching', 0.6]];
const bits = says.map(([text, pause], i) => {
  execFileSync('espeak-ng', ['-v', 'en', '-s', '150', '-w', `/tmp/ac2/s${i}.wav`, text]);
  ff('-i', `/tmp/ac2/s${i}.wav`, '-af', `silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,apad=pad_dur=${pause}`, '-ar', '48000', '-ac', '1', `/tmp/ac2/p${i}.wav`);
  return `file 'p${i}.wav'`;
});
fs.writeFileSync('/tmp/ac2/list.txt', bits.join('\n'));
ff('-f', 'concat', '-i', '/tmp/ac2/list.txt', '/tmp/ac2/mic.wav');
ff('-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=30', '-i', '/tmp/ac2/mic.wav', '-af', 'volume=0.3', '-shortest', ...H264, '/tmp/ac2/cam.mp4');
fs.writeFileSync('/tmp/subs/a.srt', '1\n00:00:01,000 --> 00:00:03,500\n<i>안녕하세요</i> 여러분\n\n2\n00:00:04,000 --> 00:00:05,000\n{\\an8}두 번째 줄 &amp; 끝\n둘째 행\n');
fs.writeFileSync('/tmp/subs/b.vtt', 'WEBVTT\n\nNOTE test\n\n00:01.000 --> 00:02.500 align:start position:10%\n<v Kim>Hello there\n\ncue-2\n00:03.000 --> 00:04.000\nSecond cue\n');
// an old Korean subtitle file (EUC-KR): "한글 자막 테스트"
fs.writeFileSync('/tmp/subs/c.srt', Buffer.concat([
  Buffer.from('1\n00:00:00,500 --> 00:00:01,500\n'), Buffer.from('c7d1b1db20c0dab8b720c5d7bdbac6ae', 'hex'), Buffer.from('\n'),
]));
console.log('test media ready');
