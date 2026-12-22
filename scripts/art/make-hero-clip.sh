#!/bin/sh
# Stand-in hero clip: a slow, seamlessly looping drift and zoom over the princess painting.
# Replace public/world/hero-back.mp4 with a real clip (1920×1080, H.264, muted, a few MB) when you have one.
ffmpeg -y -loglevel error -loop 1 -i design/source-art/hero-back-source.webp \
  -vf "scale=3840:-2,zoompan=z='1.06+0.04*sin(2*PI*on/360)':x='iw/2-(iw/zoom/2)+40*sin(2*PI*on/360)':y='ih/2-(ih/zoom/2)+18*cos(2*PI*on/360)':d=1:s=1920x1080:fps=30,format=yuv420p" \
  -frames:v 360 -c:v libx264 -preset slow -crf 28 -movflags +faststart -an public/world/hero-back.mp4
