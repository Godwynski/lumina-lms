from PIL import Image, ImageDraw, ImageFont
F=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',36)
OUT='D:/Documents/Projects/thesis/docs/paper/erd-v13/'
def bbox(im,box,bg=(230,230,230)):
    x0,y0,x1,y1=box; px=im.load(); xs=[];ys=[]
    for y in range(y0,y1):
        for x in range(x0,x1):
            if sum(px[x,y])<400: xs.append(x);ys.append(y)
    return min(xs),min(ys),max(xs),max(ys)
def fix(im,box,text):
    b=bbox(im,box); bg=im.getpixel((b[0]-6,(b[1]+b[3])//2)); d=ImageDraw.Draw(im)
    old=text.replace('2','1',1); m=d.textbbox((0,0),old,font=F)
    print(text,'old ink',b,'w',b[2]-b[0],'arial w',m[2]-m[0],'h',b[3]-b[1],m[3]-m[1],bg)
    d.rectangle((b[0]-3,b[1]-3,b[2]+3,b[3]+3),fill=bg)
    d.text((b[0]-m[0],b[1]-m[1]),text,font=F,fill=(0,0,0))
im=Image.open('image50.png'); fix(im,(100,165,400,216),'(see Figure 2)'); fix(im,(100,499,400,541),'(see Figure 2)'); fix(im,(1570,565,1900,612),'(see Figure 2.2)'); im.save(OUT+'Figure 2.1.png'); a=im.crop((0,50,1980,650))
im=Image.open('image52.png'); fix(im,(90,130,570,178),'(see Figure 2.2)'); im.save(OUT+'Figure 2.3.png'); b=im.crop((0,0,700,220))
im=Image.open('image49.png'); fix(im,(180,1348,560,1394),'(see Figure 2.2)'); im.save(OUT+'Figure 2.png'); c=im.crop((100,1260,800,1480))
S=Image.new('RGB',(1980,830),'white');S.paste(a,(0,0));S.paste(b,(0,605));S.paste(c,(800,605));S.save('after.png')
